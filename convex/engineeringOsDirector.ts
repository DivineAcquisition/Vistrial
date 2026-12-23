/**
 * Director: a request becomes a plan a person reads, and a run they start (docs/engineering-os/director.md). Synthetic
 * workspaces in development only. Everything it does is a simulation: plain code over invented sources, with pretend units.
 * It writes its own four tables, the event of each decision, and nothing else.
 *
 * Work is moved on by Convex's scheduler and never by a browser. Each step is claimed, worked out and handed in as three
 * separate moments, and each asks the guard again (lib/engineeringOs/director/guard.ts).
 */
import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { addLink } from "./engagements";
import { hasSecondFactor } from "./lib/access";
import { revisionsOf } from "./lib/agentLifecycle";
import { workspaceMutation, workspaceQuery, type MemberAccess } from "./lib/builders";
import { engineeringOsDecision, type EngineeringOsAction } from "./lib/engineeringOs/access";
import { inputProblem } from "./lib/engineeringOs/contracts";
import { LIMITS, planProblems, readySteps } from "./lib/engineeringOs/director/graph";
import { changedSources, digestOfPlan, inputsOf, latestRevision, latestSources, mayPass, planStop, sourceAt, stepStop } from "./lib/engineeringOs/director/guard";
import { DEFAULT_CEILING, discoveryPlanner } from "./lib/engineeringOs/director/planner";
import type { RunStep } from "./lib/engineeringOs/director/shapes";
import { SimulationFailure, resultProblem, simulate, workerFor, type BriefOutput, type ChecksOutput, type DecisionsOutput, type ProcessOutput } from "./lib/engineeringOs/director/simulation";
import { needed, remaining, settled, staleSteps, statusOf } from "./lib/engineeringOs/director/state";
import { activeLinks } from "./lib/engineeringOs/engagements/links";
import { backendEnvironment } from "./lib/engineeringOs/environment";
import { nameOf } from "./lib/engineeringOs/lifecycle";
import { once } from "./lib/engineeringOs/operations";
import { notFound, userError } from "./lib/errors";

type Ctx = (QueryCtx | MutationCtx) & MemberAccess;
type Plan = Doc<"engineeringOsPlans">;
type Run = Doc<"engineeringOsRuns">;
type Attempt = Doc<"engineeringOsAttempts">;

/** How long one attempt may hold a step. The work itself takes milliseconds. */
export const LEASE = 30_000;

// ---------- Who may ask ----------

/** One client's example, once the caller is known to be allowed this. Every refusal reads the same. */
async function enter(ctx: Ctx, action: EngineeringOsAction, clientId: string) {
  if (!hasSecondFactor(ctx.identity)) notFound();
  const id = ctx.db.normalizeId("clients", clientId);
  // The client guard leaves out a client the member is not assigned to.
  const client = id ? await ctx.db.get(id) : null;
  if (!client || client.workspaceId !== ctx.workspaceId) notFound();
  const fixture = (await ctx.db.query("engineeringOsFixtures").withIndex("by_workspace", (q) => q.eq("workspaceId", ctx.workspaceId)).collect()).find((row) => row.clientId === client._id);
  if (!fixture) notFound();
  const decision = await engineeringOsDecision(ctx, { workspaceId: ctx.workspaceId, userId: ctx.identity.subject, action, fixtureId: fixture._id });
  if (!decision.ok) notFound();
  return { client, fixture, grantId: decision.grant._id, operator: decision.operator && ctx.role !== "viewer" };
}

/** A plan by the id in its address, once the caller may see its client. */
async function open(ctx: Ctx, action: EngineeringOsAction, planRow: string) {
  const id = ctx.db.normalizeId("engineeringOsPlans", planRow);
  const plan = id ? await ctx.db.get(id) : null;
  if (!plan || plan.workspaceId !== ctx.workspaceId) notFound();
  return { plan, ...(await enter(ctx, action, plan.clientId)) };
}

const runOf = (ctx: Pick<QueryCtx, "db">, plan: Plan) => ctx.db.query("engineeringOsRuns").withIndex("by_plan", (q) => q.eq("workspaceId", plan.workspaceId).eq("plan", plan._id)).unique();
const attemptsOf = (ctx: Pick<QueryCtx, "db">, run: Run) => ctx.db.query("engineeringOsAttempts").withIndex("by_run", (q) => q.eq("workspaceId", run.workspaceId).eq("run", run._id)).collect();
const operationOf = (ctx: Ctx, operationId: string) => ({ workspaceId: ctx.workspaceId, actor: ctx.identity.subject, operationId });

/** Files an event with the engagement a plan was made in, when there is one. */
const about = (plan: Pick<Plan, "engagementId">) => (plan.engagementId ? { engagementId: plan.engagementId, topic: "evidence" as const, audience: "internal" as const } : {});

// ---------- What is shown ----------

const attemptView = (row: Attempt) => ({ number: row.number, state: row.state, startedAt: row.startedAt, finishedAt: row.finishedAt ?? null, cap: row.cap, charged: row.charged ?? null, code: row.code ?? null });

/** What a step made, kept as its own kind so the page can lay it out. */
export type StepOutput = { step: string } & ({ kind: "process"; value: ProcessOutput } | { kind: "decisions"; value: DecisionsOutput } | { kind: "checks"; value: ChecksOutput } | { kind: "brief"; value: BriefOutput });
const KINDS: Record<string, StepOutput["kind"]> = { process: "process", decisions: "decisions", checks: "checks", brief: "brief" };

/** Whether a failed step may be tried again now, and if not, why. Asked again when someone does. */
async function retryStop(ctx: Pick<QueryCtx, "db">, plan: Plan, run: Run, key: string, userId: string): Promise<string | null> {
  const state = run.steps.find((row) => row.key === key);
  const step = plan.steps.find((row) => row.key === key);
  if (!state || !step || state.state !== "failed") return "not_failed";
  if (run.control !== "active") return run.control === "paused" ? "run_paused" : "run_cancelled";
  if (state.attempts >= LIMITS.attempts) return "too_many_attempts";
  const stop = (await planStop(ctx, plan, userId, run.grantId)) ?? (await stepStop(ctx, plan, step, state.lifecycle));
  if (stop) return stop;
  // Enough for this and for what waits on it. Starting something the budget cannot finish would only waste units.
  return needed(plan.steps, run.steps) > remaining(plan.ceiling, run) ? "budget_too_small" : null;
}

export const desk = workspaceQuery({
  args: {},
  handler: async (ctx) => {
    if (!hasSecondFactor(ctx.identity)) notFound();
    const fixtures = await ctx.db.query("engineeringOsFixtures").withIndex("by_workspace", (q) => q.eq("workspaceId", ctx.workspaceId)).collect();
    const clients = [];
    let allowed = false;
    let operator = false;
    for (const fixture of fixtures) {
      const decision = await engineeringOsDecision(ctx, { workspaceId: ctx.workspaceId, userId: ctx.identity.subject, action: "read", fixtureId: fixture._id });
      const client = decision.ok ? await ctx.db.get(fixture.clientId) : null;
      if (!decision.ok || !client) continue;
      allowed = true;
      operator = decision.operator && ctx.role !== "viewer";
      const sources = await latestSources(ctx, { workspaceId: ctx.workspaceId, clientId: client._id });
      // Two clients can have the same name, so each says when it was added and what there is about it.
      clients.push({ id: client._id, name: client.name, addedAt: client.createdAt, sources: sources.length });
    }
    if (!allowed) notFound();
    const newest = new Map<string, Plan>();
    for (const plan of await ctx.db.query("engineeringOsPlans").withIndex("by_workspace", (q) => q.eq("workspaceId", ctx.workspaceId)).order("desc").take(60)) if (clients.some((row) => row.id === plan.clientId) && !newest.has(plan.planId)) newest.set(plan.planId, plan);
    const plans = [];
    for (const plan of [...newest.values()].slice(0, 10)) {
      const run = await runOf(ctx, plan);
      const stale = staleSteps(plan.steps, await changedSources(ctx, plan));
      plans.push({ id: plan._id, client: clients.find((row) => row.id === plan.clientId)!.name, goal: plan.goal, engagement: plan.engagementId ? ((await ctx.db.get(plan.engagementId))?.title ?? null) : null, revision: plan.revision, at: run?.changedAt ?? plan.createdAt, status: run ? statusOf(run, stale) : ("proposed" as const) });
    }
    return { operator, clients, plans, ceiling: DEFAULT_CEILING, mostUnits: LIMITS.ceiling, mostWords: LIMITS.request };
  },
});

/** One plan revision and its run, if it was started. Everything a person needs to decide the next thing. */
export const view = workspaceQuery({
  args: { planRow: v.string() },
  handler: async (ctx, args) => {
    const { plan, client, operator } = await open(ctx, "read", args.planRow);
    const run = await runOf(ctx, plan);
    const attempts = run ? await attemptsOf(ctx, run) : [];
    const changed = await changedSources(ctx, plan);
    const stale = staleSteps(plan.steps, changed);
    const latest = (await latestRevision(ctx, ctx.workspaceId, plan.planId))!;
    const status = run ? statusOf(run, stale) : null;
    const planner = await ctx.db.query("members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", ctx.workspaceId).eq("userId", plan.requestedBy)).unique();

    const sources = [];
    for (const pinned of plan.sources) {
      const row = await sourceAt(ctx, plan, pinned.key, pinned.revision);
      sources.push({ ...pinned, title: row?.title ?? "A source that is gone", kind: row?.kind ?? null, parts: (row?.parts ?? []).map((part) => ({ id: part.id, label: part.label })), changed: changed.includes(pinned.key) });
    }
    const steps = [];
    const outputs: StepOutput[] = [];
    for (const step of plan.steps) {
      const state = run?.steps.find((row) => row.key === step.key);
      const mine = attempts.filter((row) => row.step === step.key);
      const good = mine.find((row) => row.state === "succeeded" && row.output);
      const kind = KINDS[step.key];
      if (good && kind) outputs.push({ step: step.key, kind, value: JSON.parse(good.output!) } as StepOutput);
      steps.push({
        ...step,
        role: nameOf(step.roleId),
        skill: workerFor(step.skillSlug, step.version)?.contract.name ?? step.skillSlug,
        state: state?.state ?? null,
        reason: state?.reason ?? null,
        stale: stale.has(step.key),
        /** What stops it before it is started. */
        blocker: run ? null : await stepStop(ctx, plan, step),
        attempts: mine.map(attemptView),
      });
    }
    const over = status === "complete" || status === "cancelled";
    const running = run?.steps.some((row) => row.state === "running") ?? false;
    const failed = run?.steps.filter((row) => row.state === "failed") ?? [];
    const stop = run ? null : await planStop(ctx, plan, ctx.identity.subject);
    return {
      id: plan._id,
      planId: plan.planId,
      revision: plan.revision,
      latest: { id: latest._id, revision: latest.revision },
      request: plan.request,
      goal: plan.goal,
      mode: plan.mode,
      /** Where it was asked for. Null for the client as a whole. */
      engagement: plan.engagementId ? { id: plan.engagementId, title: (await ctx.db.get(plan.engagementId))?.title ?? "An engagement that is gone" } : null,
      client: { id: client._id, name: client.name },
      requestedBy: planner?.displayName ?? "A former member",
      createdAt: plan.createdAt,
      ceiling: plan.ceiling,
      rehearse: plan.rehearse,
      digest: plan.digest,
      sources,
      steps,
      outputs,
      operator,
      run: run && status ? { status, control: run.control, pausedReason: run.pausedReason ?? null, charged: run.charged, reserved: run.reserved, remaining: remaining(plan.ceiling, run), needed: needed(plan.steps, run.steps), startedAt: run.startedAt, changedAt: run.changedAt, published: run.brief !== undefined } : null,
      /** What a person may do now. Each is checked again when they do. */
      can: {
        start: operator && !run ? { ok: stop === null && steps.every((step) => step.blocker === null), reason: stop ?? steps.find((step) => step.blocker)?.blocker ?? null } : null,
        retry: operator && run ? await Promise.all(failed.map(async (row) => ({ step: row.key, attempt: row.attempts + 1, reason: await retryStop(ctx, plan, run, row.key, ctx.identity.subject) }))) : [],
        pause: operator && run?.control === "active" && !over && status !== "stale" && (running || readySteps(plan.steps, run.steps).length > 0),
        resume: operator && run?.control === "paused",
        cancel: operator && run !== null && !over,
        revise: operator && !running && latest._id === plan._id,
      },
    };
  },
});

/** One place in one source, as the plan read it. Checked now, so a link stops working the moment access does. */
export const evidence = workspaceQuery({
  args: { planRow: v.string(), source: v.string(), revision: v.number(), part: v.string() },
  handler: async (ctx, args) => {
    const { plan, client } = await open(ctx, "read", args.planRow);
    if (!plan.sources.some((row) => row.key === args.source && row.revision === args.revision)) notFound();
    const row = await sourceAt(ctx, plan, args.source, args.revision);
    if (!row || !row.parts.some((part) => part.id === args.part)) notFound();
    return { client: client.name, title: row.title, kind: row.kind, revision: row.revision, parts: row.parts, part: args.part, changedSince: (await changedSources(ctx, plan)).includes(row.key) };
  },
});

// ---------- What a person decides. Each names its permission, happens once and leaves an event. ----------
// Director's history is read by everyone who may see the workspace, so no event names a client.

const operationId = v.string();

/** Proposes a plan, or says why there is none. It reads the names of sources and starts nothing. */
export const propose = workspaceMutation({
  args: { operationId, clientId: v.string(), request: v.string(), ceiling: v.number(), rehearse: v.boolean(), revises: v.optional(v.object({ planRow: v.string() })), /** Asked for inside one engagement: it reads only what is linked there. */ engagementId: v.optional(v.string()) },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { client, fixture } = await enter(ctx, "request", args.clientId);
    const request = args.request.replace(/\s+/g, " ").trim();
    if (!request) throw userError("Say what you want prepared.");
    if (request.length > LIMITS.request) throw userError(`Keep it under ${LIMITS.request} characters.`);
    const earlier = args.revises ? (await open(ctx, "request", args.revises.planRow)).plan : null;
    const wanted = args.engagementId === undefined ? null : ctx.db.normalizeId("engagements", args.engagementId);
    const engagement = wanted ? await ctx.db.get(wanted) : null;
    // Another client's engagement, or one that is not there, is not found. It is never quietly dropped.
    if (args.engagementId !== undefined && (!engagement || engagement.workspaceId !== ctx.workspaceId || engagement.clientId !== client._id)) notFound();
    type Receipt = { outcome: "proposed"; planRow: Id<"engineeringOsPlans"> } | { outcome: "clarify" | "unsupported" | "missing"; words: string } | { outcome: "refused"; reason: string };
    return once<Receipt>(ctx, operationOf(ctx, id), { propose: args }, async () => {
      if (earlier) {
        if ((await latestRevision(ctx, ctx.workspaceId, earlier.planId))?._id !== earlier._id) return { receipt: { outcome: "refused", reason: "plan_superseded" } };
        if ((await runOf(ctx, earlier))?.steps.some((row) => row.state === "running")) return { receipt: { outcome: "refused", reason: "run_busy" } };
        // A plan stays with the engagement it was made in.
        if (earlier.engagementId !== engagement?._id) return { receipt: { outcome: "refused", reason: "made_for_another" } };
      }
      if (engagement && (engagement.stage === "archived" || engagement.stage === "completed")) return { receipt: { outcome: "refused", reason: "engagement_closed" } };
      const linked = engagement ? new Set((await activeLinks(ctx, engagement)).filter((row) => row.kind === "source").map((row) => row.ref)) : null;
      const scope = { workspaceId: ctx.workspaceId, clientId: client._id };
      const sources = (await latestSources(ctx, scope)).filter((row) => !linked || linked.has(row.key)).map((row) => ({ key: row.key, revision: row.revision, kind: row.kind }));
      const answer = discoveryPlanner.plan({ text: request, sources: sources.map(({ key, kind }) => ({ key, kind })) });
      if (answer.kind !== "plan") return { receipt: { outcome: answer.kind, words: answer.words } };
      const used = new Set(answer.steps.flatMap((step) => step.inputs));
      const draft = {
        ...scope,
        fixtureId: fixture._id,
        ...(engagement ? { engagementId: engagement._id } : {}),
        planId: earlier?.planId ?? crypto.randomUUID(),
        revision: (earlier?.revision ?? 0) + 1,
        requestedBy: ctx.identity.subject,
        request,
        goal: answer.goal,
        planner: { id: discoveryPlanner.id, version: discoveryPlanner.version },
        mode: "simulation" as const,
        sources: sources.filter((row) => used.has(row.key)).map(({ key, revision }) => ({ key, revision })),
        steps: answer.steps,
        ceiling: args.ceiling,
        rehearse: args.rehearse,
      };
      const problem = planProblems(draft)[0];
      if (problem) return { receipt: { outcome: "refused", reason: problem.code } };
      const planRow = await ctx.db.insert("engineeringOsPlans", { ...draft, digest: await digestOfPlan(draft), createdAt: Date.now() });
      return { receipt: { outcome: "proposed", planRow }, event: { action: "planProposed", roleId: "director", ...about(draft), summary: `A plan was proposed, version ${draft.revision}.`, reason: draft.goal } };
    });
  },
});

type Decision = { outcome: "done" } | { outcome: "refused"; reason: string };

/** Starts exactly the plan that was read. Asked twice, by either button or connection, it is started once. */
export const start = workspaceMutation({
  args: { operationId, planRow: v.string(), digest: v.string() },
  syntheticToo: true,
  handler: async (ctx, args) => {
    const { plan, grantId } = await open(ctx, "dispatch", args.planRow);
    return once<Decision>(ctx, operationOf(ctx, args.operationId), { start: plan._id, digest: args.digest }, async () => {
      if (await runOf(ctx, plan)) return { receipt: { outcome: "done" } };
      if (args.digest !== plan.digest) return { receipt: { outcome: "refused", reason: "plan_changed" } };
      const stop = await planStop(ctx, plan, ctx.identity.subject);
      if (stop) return { receipt: { outcome: "refused", reason: stop } };
      const steps: RunStep[] = [];
      for (const step of plan.steps) {
        const blocked = await stepStop(ctx, plan, step);
        if (blocked) return { receipt: { outcome: "refused", reason: blocked } };
        steps.push({ key: step.key, state: "waiting", attempts: 0, lifecycle: await revisionsOf(ctx, ctx.workspaceId, step.roleId, { slug: step.skillSlug, version: step.version }) });
      }
      const now = Date.now();
      const runId = await ctx.db.insert("engineeringOsRuns", { workspaceId: ctx.workspaceId, clientId: plan.clientId, plan: plan._id, planDigest: plan.digest, actor: ctx.identity.subject, grantId, control: "active", steps, reserved: 0, charged: 0, startedBy: ctx.identity.subject, startedAt: now, changedAt: now });
      await wake(ctx, plan, (await ctx.db.get(runId))!);
      return { receipt: { outcome: "done" }, event: { action: "runStarted", roleId: "director", ...about(plan), summary: `A simulation was started, plan version ${plan.revision}, up to ${plan.ceiling} units.`, reason: "It sends nothing and approves nothing." } };
    });
  },
});

/** Tries one failed step again. `attempt` is the try being asked for, so a late second press asks for one that has been made. */
export const retry = workspaceMutation({
  args: { operationId, planRow: v.string(), step: v.string(), attempt: v.number() },
  syntheticToo: true,
  handler: async (ctx, args) => {
    const { plan } = await open(ctx, "dispatch", args.planRow);
    return once<Decision>(ctx, operationOf(ctx, args.operationId), { retry: plan._id, step: args.step, attempt: args.attempt }, async () => {
      const run = await runOf(ctx, plan);
      const state = run?.steps.find((row) => row.key === args.step);
      if (!run || !state) return { receipt: { outcome: "refused", reason: "not_failed" } };
      if (args.attempt !== state.attempts + 1) return { receipt: { outcome: "refused", reason: "already_retried" } };
      const stop = await retryStop(ctx, plan, run, args.step, ctx.identity.subject);
      if (stop) return { receipt: { outcome: "refused", reason: stop } };
      const next = await write(ctx, run, { steps: change(run, args.step, { state: "waiting", reason: undefined }) });
      await wake(ctx, plan, next);
      return { receipt: { outcome: "done" }, event: { action: "stepRetried", roleId: "director", ...about(plan), summary: `${plan.steps.find((row) => row.key === args.step)!.title} was tried again, attempt ${args.attempt}.`, reason: `It had stopped with ${state.reason ?? "no reason"}.` } };
    });
  },
});

export const pause = workspaceMutation({
  args: { operationId, planRow: v.string() },
  syntheticToo: true,
  handler: async (ctx, args) => {
    // Stopping needs less than starting: it works while agents are paused or halted.
    const { plan } = await open(ctx, "request", args.planRow);
    return once<Decision>(ctx, operationOf(ctx, args.operationId), { pause: plan._id }, async () => {
      const run = await runOf(ctx, plan);
      if (!run || run.control !== "active" || run.brief) return { receipt: { outcome: "refused", reason: "not_running" } };
      await write(ctx, run, { control: "paused", pausedReason: undefined });
      return { receipt: { outcome: "done" }, event: { action: "runPaused", roleId: "director", ...about(plan), summary: "The simulation was paused. Work already under way finishes.", reason: "A person paused it." } };
    });
  },
});

/** Goes on from what is finished, under the permission of the person who resumes it. */
export const resume = workspaceMutation({
  args: { operationId, planRow: v.string() },
  syntheticToo: true,
  handler: async (ctx, args) => {
    const { plan, grantId } = await open(ctx, "dispatch", args.planRow);
    return once<Decision>(ctx, operationOf(ctx, args.operationId), { resume: plan._id }, async () => {
      const run = await runOf(ctx, plan);
      if (!run || run.control !== "paused") return { receipt: { outcome: "refused", reason: "not_paused" } };
      const stop = await planStop(ctx, plan, ctx.identity.subject);
      if (stop) return { receipt: { outcome: "refused", reason: stop } };
      const next = await write(ctx, run, { control: "active", pausedReason: undefined, actor: ctx.identity.subject, grantId });
      await wake(ctx, plan, next);
      return { receipt: { outcome: "done" }, event: { action: "runResumed", roleId: "director", ...about(plan), summary: "The simulation went on from what was finished.", reason: "A person resumed it." } };
    });
  },
});

/** Ends it for good. What was finished stays readable, and anything handed in later is not kept. */
export const cancel = workspaceMutation({
  args: { operationId, planRow: v.string() },
  syntheticToo: true,
  handler: async (ctx, args) => {
    const { plan } = await open(ctx, "request", args.planRow);
    return once<Decision>(ctx, operationOf(ctx, args.operationId), { cancel: plan._id }, async () => {
      const run = await runOf(ctx, plan);
      if (!run || run.control === "cancelled" || run.brief) return { receipt: { outcome: "refused", reason: "not_running" } };
      let current = run;
      for (const attempt of (await attemptsOf(ctx, run)).filter((row) => row.state === "running")) current = await settle(ctx, current, attempt, { state: "cancelled", code: "run_cancelled" });
      await write(ctx, current, { control: "cancelled", steps: current.steps.map((row) => (row.state === "done" ? row : { ...row, state: "cancelled" as const, reason: "run_cancelled" })) });
      return { receipt: { outcome: "done" }, event: { action: "runCancelled", roleId: "director", ...about(plan), summary: "The simulation was cancelled. What was finished is kept.", reason: "A person cancelled it." } };
    });
  },
});

// ---------- How work moves on ----------

const change = (run: Run, key: string, next: Partial<RunStep>) => run.steps.map((row) => (row.key === key ? { ...row, ...next } : row));

async function write(ctx: MutationCtx, run: Run, next: Partial<Omit<Run, "_id" | "_creationTime">>): Promise<Run> {
  const changed = { ...next, changedAt: Date.now() };
  await ctx.db.patch(run._id, changed);
  return { ...run, ...changed };
}

/** Sends a worker for each step that could start. Asking twice is harmless: the claim decides. */
async function wake(ctx: MutationCtx, plan: Plan, run: Run) {
  if (run.control !== "active") return;
  for (const step of readySteps(plan.steps, run.steps)) await ctx.scheduler.runAfter(0, internal.engineeringOsDirector.work, { runId: run._id, step: step.key });
}

/** Closes an attempt and its hold on the budget, once. A cost nobody can vouch for is the whole cap. */
async function settle(ctx: MutationCtx, run: Run, attempt: Attempt, end: { state: Exclude<Attempt["state"], "running">; code?: string; cost?: unknown; output?: string }): Promise<Run> {
  const { charged } = settled(end.cost, attempt.cap);
  await ctx.db.patch(attempt._id, { state: end.state, finishedAt: Date.now(), charged, ...(end.code ? { code: end.code } : {}), ...(end.output === undefined ? {} : { output: end.output }) });
  return write(ctx, run, { reserved: run.reserved - attempt.cap, charged: run.charged + charged });
}

/** A rule stopped a step. One that may pass pauses the run and leaves the step as it was. */
async function stopStep(ctx: MutationCtx, run: Run, key: string, reason: string) {
  // The plan is stale while a source is changed, and says so by itself. The step is not marked.
  if (reason === "source_changed" || reason === "plan_superseded") return;
  await write(ctx, run, mayPass(reason) ? { control: "paused", pausedReason: reason } : { steps: change(run, key, { state: "blocked", reason }) });
}

/** Takes a step for one attempt and holds its units, in one transaction. Null when there is nothing to take. */
export const claim = internalMutation({
  args: { runId: v.id("engineeringOsRuns"), step: v.string() },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    const plan = run ? await ctx.db.get(run.plan) : null;
    if (!run || !plan || run.control !== "active" || run.planDigest !== plan.digest) return null;
    const step = readySteps(plan.steps, run.steps).find((row) => row.key === args.step);
    if (!step || run.steps.filter((row) => row.state === "running").length >= LIMITS.concurrency) return null;
    const state = run.steps.find((row) => row.key === step.key)!;
    const stop = (await planStop(ctx, plan, run.actor, run.grantId)) ?? (await stepStop(ctx, plan, step, state.lifecycle)) ?? (state.attempts >= LIMITS.attempts ? "too_many_attempts" : step.cap > remaining(plan.ceiling, run) ? "budget_too_small" : null);
    if (stop) {
      await stopStep(ctx, run, step.key, stop);
      return null;
    }
    // Only what this step was promised: its own sources as pinned, and what the steps before it handed in for this run.
    const sources = await inputsOf(ctx, plan, step);
    const handed: Record<string, unknown> = {};
    for (const key of step.dependsOn) {
      const id = run.steps.find((row) => row.key === key)?.attemptId;
      const made = id ? await ctx.db.get(id) : null;
      if (made?.run === run._id && made.state === "succeeded" && made.output) handed[key] = JSON.parse(made.output);
    }
    const input = { clientId: plan.clientId, sources, ...handed };
    if (!sources || inputProblem(workerFor(step.skillSlug, step.version)!.contract, input)) {
      await stopStep(ctx, run, step.key, sources ? "invalid_input" : "source_missing");
      return null;
    }
    const now = Date.now();
    const number = state.attempts + 1;
    const attemptId = await ctx.db.insert("engineeringOsAttempts", { workspaceId: run.workspaceId, clientId: run.clientId, run: run._id, step: step.key, number, state: "running", startedAt: now, expiresAt: now + LEASE, cap: step.cap });
    await write(ctx, run, { reserved: run.reserved + step.cap, steps: change(run, step.key, { state: "running", attempts: number, attemptId, reason: undefined }) });
    await ctx.scheduler.runAfter(LEASE, internal.engineeringOsDirector.expire, { attemptId });
    return { attemptId, number, skillSlug: step.skillSlug, version: step.version, input: JSON.stringify(input), rehearse: plan.rehearse };
  },
});

/** The attempt's run and plan, when it still holds its step. A cancelled, expired or replaced attempt holds nothing. */
async function held(ctx: MutationCtx, attemptId: Id<"engineeringOsAttempts">) {
  const attempt = await ctx.db.get(attemptId);
  const run = attempt ? await ctx.db.get(attempt.run) : null;
  const plan = run ? await ctx.db.get(run.plan) : null;
  const state = run?.steps.find((row) => row.key === attempt?.step);
  return attempt && run && plan && attempt.state === "running" && state?.state === "running" && state.attemptId === attempt._id ? { attempt, run, plan } : null;
}

/** Time is up: nobody knows what the worker did, so its whole cap is spent and a person may try again. */
async function giveUp(ctx: MutationCtx, { attempt, run, plan }: { attempt: Attempt; run: Run; plan: Plan }) {
  const next = await settle(ctx, run, attempt, { state: "expired", code: "interrupted" });
  await wake(ctx, plan, await write(ctx, next, { steps: change(next, attempt.step, { state: "failed", reason: "interrupted" }) }));
}

export const expire = internalMutation({
  args: { attemptId: v.id("engineeringOsAttempts") },
  handler: async (ctx, args) => {
    const now = await held(ctx, args.attemptId);
    if (now && now.attempt.expiresAt <= Date.now()) await giveUp(ctx, now);
    return null;
  },
});

/** Hands in one attempt. Everything is asked again before its output is kept, and the brief is published here, once. */
export const finish = internalMutation({
  args: { attemptId: v.id("engineeringOsAttempts"), output: v.optional(v.string()), cost: v.optional(v.any()), code: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ kept: boolean }> => {
    const now = await held(ctx, args.attemptId);
    if (!now) return { kept: false };
    const { attempt, run, plan } = now;
    if (attempt.expiresAt <= Date.now()) {
      await giveUp(ctx, now);
      return { kept: false };
    }
    const step = plan.steps.find((row) => row.key === attempt.step)!;
    const state = run.steps.find((row) => row.key === step.key)!;
    const fail = async (code: string) => {
      const next = await settle(ctx, run, attempt, { state: "failed", code, cost: args.cost });
      await wake(ctx, plan, await write(ctx, next, { steps: change(next, step.key, { state: "failed", reason: code }) }));
      return { kept: false };
    };

    const stop = (await planStop(ctx, plan, run.actor, run.grantId)) ?? (await stepStop(ctx, plan, step, state.lifecycle));
    if (stop) {
      const next = await settle(ctx, run, attempt, { state: "discarded", code: stop, cost: args.cost });
      await stopStep(ctx, await write(ctx, next, { steps: change(next, step.key, { state: "failed", reason: stop }) }), step.key, stop);
      return { kept: false };
    }
    if (args.code !== undefined || args.output === undefined) return fail(args.code ?? "invalid_output");
    if (!settled(args.cost, attempt.cap).known) return fail("cost_unknown");
    const sources = await inputsOf(ctx, plan, step);
    const handed: Record<string, unknown> = {};
    for (const key of step.dependsOn) handed[key] = JSON.parse((await ctx.db.get(run.steps.find((row) => row.key === key)!.attemptId!))!.output!);
    const problem = resultProblem(workerFor(step.skillSlug, step.version)!.contract, { clientId: plan.clientId, sources, ...handed }, JSON.parse(args.output));
    if (problem) return fail(problem);

    const next = await settle(ctx, run, attempt, { state: "succeeded", cost: args.cost, output: args.output });
    const steps = change(next, step.key, { state: "done", reason: undefined });
    const last = steps.every((row) => row.state === "done");
    await wake(ctx, plan, await write(ctx, next, { steps, ...(last ? { brief: attempt._id } : {}) }));
    if (last && plan.engagementId) await fileBrief(ctx, plan, run.actor);
    return { kept: true };
  },
});

/** Puts a finished brief with the engagement it was asked for in, once. `planStop` has just checked that they still belong together. */
async function fileBrief(ctx: MutationCtx, plan: Plan, actor: string) {
  const engagement = plan.engagementId ? await ctx.db.get(plan.engagementId) : null;
  if (!engagement || engagement.clientId !== plan.clientId) return;
  if ((await activeLinks(ctx, engagement)).some((row) => row.kind === "brief" && row.ref === plan._id)) return;
  const { event } = await addLink(ctx, engagement, { kind: "brief", ref: plan._id, version: plan.revision }, "Director's discovery brief", actor);
  const operationId = `brief-${plan._id}`;
  await ctx.db.insert("engineeringOsEvents", { ...event, workspaceId: plan.workspaceId, engagementId: engagement._id, audience: "internal", at: Date.now(), actor: "engineeringOs", reason: "It was asked for in this engagement.", operationId, requestDigest: operationId, receipt: "{}" });
}

/** One worker, for one step. It may be sent twice, or die: the claim and the lease settle both. */
export const work = internalAction({
  args: { runId: v.id("engineeringOsRuns"), step: v.string() },
  handler: async (ctx, args): Promise<null> => {
    const job = await ctx.runMutation(internal.engineeringOsDirector.claim, args);
    if (!job) return null;
    let made: { output?: string; cost?: unknown; code?: string };
    try {
      const result = simulate({ skillSlug: job.skillSlug, version: job.version, input: JSON.parse(job.input), attempt: job.number, rehearse: job.rehearse });
      made = { output: JSON.stringify(result.output), cost: result.cost };
    } catch (error) {
      // A code, never the message: it could repeat what a source said.
      made = { code: error instanceof SimulationFailure ? error.code : "worker_failed" };
    }
    await ctx.runMutation(internal.engineeringOsDirector.finish, { attemptId: job.attemptId, ...made });
    return null;
  },
});

/**
 * Adds a new revision of one source, to see what a change does. From the command line, on a development deployment:
 *   npx convex run engineeringOsDirector:reviseSource '{"target":"<this deployment>","workspaceId":"…","key":"note-1","part":"rate","text":"Staff time costs $40 per hour."}'
 */
export const reviseSource = internalMutation({
  args: { target: v.string(), workspaceId: v.id("workspaces"), key: v.string(), part: v.string(), text: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const environment = backendEnvironment();
    const workspace = await ctx.db.get(args.workspaceId);
    if (!environment.ok || args.target !== environment.deployment || !workspace?.synthetic) throw userError("Refused: this is not a synthetic workspace of this deployment.", "not_allowed");
    const fixture = await ctx.db.query("engineeringOsFixtures").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).first();
    const row = fixture ? (await latestSources(ctx, { workspaceId: args.workspaceId, clientId: fixture.clientId })).find((source) => source.key === args.key) : null;
    if (!row || !row.parts.some((part) => part.id === args.part)) throw userError("Refused: there is no such place in a source.");
    await ctx.db.insert("engineeringOsSources", { workspaceId: row.workspaceId, clientId: row.clientId, fixtureId: row.fixtureId, key: row.key, kind: row.kind, title: row.title, revision: row.revision + 1, parts: row.parts.map((part) => (part.id === args.part ? { ...part, text: args.text } : part)), createdAt: Date.now() });
    return { key: row.key, revision: row.revision + 1 };
  },
});

