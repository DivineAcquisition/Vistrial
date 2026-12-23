import { requireClientIn } from "./lib/clients";
import { requireWork } from "./lib/roles";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { workspaceMutation, workspaceQuery } from "./lib/builders";
import { writeAudit } from "./lib/audit";
import { PLATFORM_CEILING, SOFT_WARNING_RATIO, capScope, dayKey, overCap } from "./lib/caps";
import { addDaySpend, daySpend } from "./lib/capRows";
import { CATALOG, currentAgentSlug, isAgentLive } from "./catalog";
import { assertClaims, assertSourcesExist } from "./lib/evidence";
import { SYNTHETIC_WORDS } from "./lib/engineeringOs/environment";
import { notFound, userError } from "./lib/errors";
import { ModelError, NO_SPEND, complete, type Spend } from "./lib/modelRouter";
import { driveTools } from "./lib/integrations/google/driveTools";
import { completeWithTools } from "./lib/toolRouter";
import { capsFor, choiceFor, resolveRoute, runnableChoice, skillNeeds } from "./lib/modelChoice";
import { markOf, parseModelRoute } from "./lib/models";
import { INJECTION_FIXTURE, TEST_SKILL, devSkillsEnabled, isActionTool, isCollectTool, wrapUntrusted } from "./lib/registry";
import { collectResult, type Platform } from "./lib/researchShapes";
import { saveSourceRef, setSourceStatus } from "./lib/sourceRefs";
import { cleanFactValue, writeFact } from "./lib/facts";
import { estimateCents } from "./lib/estimate";
import { MUTATION_TOOLS as MI_TOOLS } from "./skills/marketIntelligence/tools";
import { OFFER_TOOLS } from "./skills/offerIntelligence/tools";
import { CREATIVE_TOOLS } from "./skills/creativeProduction/tools";
import { GD_MUTATION_TOOLS } from "./skills/growthDiagnostics/tools";
import { PF_MUTATION_TOOLS } from "./skills/pipelineForensics/tools";
import { FU_MUTATION_TOOLS } from "./skills/followUpEngine/tools";
import { PBS_MUTATION_TOOLS } from "./skills/playbookStudy/tools";
import { DBR_MUTATION_TOOLS } from "./skills/dealBriefing/tools";
import { CR_MUTATION_TOOLS } from "./skills/callReview/tools";
import { OBP_MUTATION_TOOLS } from "./skills/objectionPlaybook/tools";
import { PA_MUTATION_TOOLS } from "./skills/proposalArchitect/tools";
import { LP_MUTATION_TOOLS } from "./skills/landingTeardown/tools";
import { LPB_MUTATION_TOOLS } from "./skills/landingPageBuild/tools";
import { TREND_TOOLS } from "./skills/industryTrends/tools";
import { PROPOSER_TOOLS } from "./skills/taskProposer/tools";
import { liveEnv, runAdapter } from "./adapters";
import { assertDeclared, skillFor } from "./lib/skills";
import { assertCanSpend, chargeUsage } from "./lib/billing";
import { requireSpendApproval } from "./lib/approvals";
import { runChanged } from "./lib/briefing";
import { lifecycleStop, revisionsOf, stopWords } from "./lib/agentLifecycle";

const OPEN = new Set(["queued", "running", "waiting"]);

/** Every skill's code-only tools, by slug. */
// Read when a tool runs, not when this file loads: the skills import this file too, and whichever loads first would
// otherwise find some of these not there yet.
export const mutationTools = () => ({ ...MI_TOOLS, ...OFFER_TOOLS, ...GD_MUTATION_TOOLS, ...CREATIVE_TOOLS, ...LP_MUTATION_TOOLS, ...LPB_MUTATION_TOOLS, ...PROPOSER_TOOLS, ...TREND_TOOLS, ...PF_MUTATION_TOOLS, ...PBS_MUTATION_TOOLS, ...DBR_MUTATION_TOOLS , ...FU_MUTATION_TOOLS, ...CR_MUTATION_TOOLS, ...OBP_MUTATION_TOOLS, ...PA_MUTATION_TOOLS });

type StopReason = "cap" | "error" | "cancelled" | "halted" | "done";

async function controls(ctx: QueryCtx, workspaceId: Id<"workspaces">) {
  const workspace = await ctx.db
    .query("workspaceControls")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .unique();
  const platform = await ctx.db
    .query("platformControls")
    .withIndex("by_key", (q) => q.eq("key", "platform"))
    .unique();
  return { paused: workspace?.agentsPaused === true, halted: platform?.halted === true };
}

async function stepCount(ctx: QueryCtx, run: Doc<"agentRuns">) {
  return ctx.db
    .query("runSteps")
    .withIndex("by_workspace_run", (q) => q.eq("workspaceId", run.workspaceId).eq("runId", run._id))
    .take(PLATFORM_CEILING.maxSteps + 1);
}

async function stopRun(
  ctx: MutationCtx,
  run: Doc<"agentRuns">,
  stopReason: StopReason,
  status: "stopped" | "failed" | "completed",
  costCents = run.costCents,
) {
  await ctx.db.patch(run._id, { status, stopReason, finishedAt: Date.now() });
  await writeAudit(ctx, {
    workspaceId: run.workspaceId,
    actorType: "system",
    actorId: "runtime",
    action: "run.finished",
    subject: run._id,
    count: costCents,
  });
  // The Briefing hears of it, and any draft the run made joins the approvals queue.
  await runChanged(ctx, run._id);
}

/** What the agent's or skill's state in this organization says about a run already under way. */
function runStop(ctx: QueryCtx, run: Doc<"agentRuns">) {
  const version = run.skillVersion ?? skillFor(run.skillSlug)?.version;
  return lifecycleStop(ctx, { workspaceId: run.workspaceId, agentSlug: run.agentSlug, ...(version ? { skill: { slug: run.skillSlug, version } } : {}), asked: { revisions: run.lifecycle } });
}

/** The person who started the run must still be an active member, or the run stops. */
async function starterActive(ctx: QueryCtx, run: Doc<"agentRuns">) {
  const member = await ctx.db
    .query("members")
    .withIndex("by_workspace_user", (q) => q.eq("workspaceId", run.workspaceId).eq("userId", run.startedBy))
    .unique();
  return member?.active === true;
}

export const devSkill = workspaceQuery({
  args: {},
  handler: async () => {
    const skill = skillFor(TEST_SKILL);
    if (!skill) return null;
    return { slug: skill.slug, name: skill.name, status: "available" as const, agentSlug: skill.agentSlug };
  },
});

export const list = workspaceQuery({
  args: { agentSlug: v.string() },
  handler: async (ctx, input) => {
    const args = { agentSlug: currentAgentSlug(input.agentSlug) };
    const rows = await ctx.db
      .query("agentRuns")
      .withIndex("by_workspace_agent", (q) => q.eq("workspaceId", ctx.workspaceId).eq("agentSlug", args.agentSlug))
      .order("desc")
      .take(20);
    return rows.map((row) => ({
      id: row._id,
      skillSlug: row.skillSlug,
      status: row.status,
      stopReason: row.stopReason ?? null,
      costCents: row.costCents,
      startedAt: row.startedAt,
    }));
  },
});

const runStatus = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("waiting"),
  v.literal("needsInput"),
  v.literal("completed"),
  v.literal("failed"),
  v.literal("stopped"),
);

/** The Runs page: newest first, a page at a time, with optional filters. */
export const page = workspaceQuery({
  args: {
    paginationOpts: paginationOptsValidator,
    status: v.optional(runStatus),
    agentSlug: v.optional(v.string()),
    skillSlug: v.optional(v.string()),
    startedByMe: v.optional(v.boolean()),
    since: v.optional(v.number()),
  },
  handler: async (ctx, input) => {
    const args = { ...input, agentSlug: input.agentSlug === undefined ? undefined : currentAgentSlug(input.agentSlug) };
    const base = args.status
      ? ctx.db
          .query("agentRuns")
          .withIndex("by_workspace_status", (q) => q.eq("workspaceId", ctx.workspaceId).eq("status", args.status!))
      : args.agentSlug
        ? ctx.db
            .query("agentRuns")
            .withIndex("by_workspace_agent", (q) => q.eq("workspaceId", ctx.workspaceId).eq("agentSlug", args.agentSlug!))
        : ctx.db.query("agentRuns").withIndex("by_workspace", (q) => q.eq("workspaceId", ctx.workspaceId));
    const result = await base
      .order("desc")
      .filter((q) =>
        q.and(
          args.agentSlug ? q.eq(q.field("agentSlug"), args.agentSlug) : true,
          args.skillSlug ? q.eq(q.field("skillSlug"), args.skillSlug) : true,
          args.startedByMe ? q.eq(q.field("startedBy"), ctx.identity.subject) : true,
          args.since !== undefined ? q.gte(q.field("startedAt"), args.since) : true,
        ),
      )
      .paginate(args.paginationOpts);
    return {
      ...result,
      page: result.page.map((row) => ({
        id: row._id,
        agentSlug: row.agentSlug,
        skillSlug: row.skillSlug,
        status: row.status,
        stopReason: row.stopReason ?? null,
        costCents: row.costCents,
        startedAt: row.startedAt,
        finishedAt: row.finishedAt ?? null,
        startedByMe: row.startedBy === ctx.identity.subject,
      })),
    };
  },
});

/** The live panel: runs that are still going, newest first. */
export const open = workspaceQuery({
  args: {},
  handler: async (ctx) => {
    const rows: Doc<"agentRuns">[] = [];
    for (const status of ["queued", "running", "waiting"] as const) {
      rows.push(
        ...(await ctx.db
          .query("agentRuns")
          .withIndex("by_workspace_status", (q) => q.eq("workspaceId", ctx.workspaceId).eq("status", status))
          .order("desc")
          .take(10)),
      );
    }
    return rows
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 10)
      .map((row) => ({
        id: row._id,
        agentSlug: row.agentSlug,
        skillSlug: row.skillSlug,
        status: row.status,
        costCents: row.costCents,
        startedAt: row.startedAt,
      }));
  },
});

/** Run metadata only. Artifact bodies load one at a time through `artifact`. */
export const get = workspaceQuery({
  args: { runId: v.id("agentRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run || run.workspaceId !== ctx.workspaceId) notFound();
    const steps = await stepCount(ctx, run);
    const artifacts = await ctx.db
      .query("runArtifacts")
      .withIndex("by_workspace_run", (q) => q.eq("workspaceId", ctx.workspaceId).eq("runId", run._id))
      .take(PLATFORM_CEILING.maxSteps + 1);
    const assets = await ctx.db
      .query("assets")
      .withIndex("by_workspace_run", (q) => q.eq("workspaceId", ctx.workspaceId).eq("createdByRun", run._id))
      .take(20);
    const caps = await capsOfRun(ctx, run);
    const day = dayKey(run.startedAt);
    const starter = await ctx.db
      .query("members")
      .withIndex("by_workspace_user", (q) => q.eq("workspaceId", ctx.workspaceId).eq("userId", run.startedBy))
      .unique();
    return {
      id: run._id,
      agentSlug: run.agentSlug,
      skillSlug: run.skillSlug,
      status: run.status,
      stopReason: run.stopReason ?? null,
      costCents: run.costCents,
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt ?? null,
      startedByName: starter?.displayName ?? null,
      /** The model that did this run's writing, as stored when it ran. Null on older runs. */
      model: markOf(run.madeWith),
      caps: {
        maxCostCentsPerRun: caps.maxCostCentsPerRun,
        maxCostCentsPerDay: caps.maxCostCentsPerDay,
        maxSteps: caps.maxSteps,
        maxDurationMs: caps.maxDurationMs,
        softWarningCents: caps.maxCostCentsPerRun * SOFT_WARNING_RATIO,
        /** "skill" when the skill has its own caps and day budget, "agent" when it shares the agent's. */
        scope: capScope(run.skillSlug) === undefined ? ("agent" as const) : ("skill" as const),
      },
      daySpentCents: await daySpend(ctx, ctx.workspaceId, run.agentSlug, run.skillSlug, day),
      steps: steps
        .sort((a, b) => a.index - b.index)
        .map((step) => ({
          id: step._id,
          index: step.index,
          kind: step.kind,
          toolSlug: step.toolSlug ?? null,
          workKind: step.kind === "model" ? (step.workKind ?? "write") : null,
          /** The model this step ran on, from the route stored with it. */
          model: step.kind === "model" ? markOf(parseModelRoute(step.modelRoute)) : null,
          status: step.status,
          resultCode: step.resultCode,
          durationMs: step.durationMs,
          inputTokens: step.inputTokens,
          outputTokens: step.outputTokens,
          webSearches: step.webSearches ?? 0,
          webFetches: step.webFetches ?? 0,
          phase: step.phase ?? null,
          /** When the step was recorded, for the live feed's timings. */
          at: step._creationTime,
        })),
      artifacts: artifacts.map((row) => ({ id: row._id, kind: row.kind, byteSize: row.byteSize, stepId: row.stepId })),
      assets: assets.map((row) => ({
        id: row._id,
        title: row.title,
        kind: row.kind,
        status: row.status,
        currentVersion: row.currentVersion,
      })),
    };
  },
});

/** One artifact body, checked against the caller's workspace every time. */
export const artifact = workspaceQuery({
  args: { artifactId: v.id("runArtifacts") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.artifactId);
    if (!row || row.workspaceId !== ctx.workspaceId) notFound();
    return { id: row._id, kind: row.kind, byteSize: row.byteSize, body: row.body ?? "" };
  },
});

/**
 * Starts a run. Shared by the public start (a signed-in member) and development tools that drive the real
 * path from the dashboard; `checkCredit` is off only for the latter.
 */
export async function startRunFor(
  ctx: MutationCtx,
  {
    workspaceId,
    userId,
    role,
    checkCredit = true,
    free = false,
    packageId,
    capCentsOverride,
    projectId,
    inputRef,
    clientId,
    clientAnswers,
    ...input
  }: {
    workspaceId: Id<"workspaces">;
    userId: string;
    role: string;
    checkCredit?: boolean;
    /** Onboarding's free session: no credit check, and nothing is charged to the workspace. */
    free?: boolean;
    /** The first package this run belongs to, and the most it may cost us (cents). Only with `free`. */
    packageId?: Id<"firstPackages">;
    capCentsOverride?: number;
    agentSlug: string;
    skillSlug: string;
    projectId?: Id<"researchProjects">;
    /** What the run works on when it is not a research project: the id of a record the skill reads. */
    inputRef?: string;
    /** The client the run is for, when it has no project to take one from. The caller has already checked it. */
    clientId?: Id<"clients">;
    /** What was said about that client, by question key. Dropped when the run is not for a client. */
    clientAnswers?: Record<string, string>;
    mode?: "thorough" | "fast";
    /** The model a person picked for this run. Missing means the one they last chose for this kind of work, else the platform's route. */
    model?: string;
    /** Nobody started this by hand (the weekly plan): it runs on the platform's route, whatever `userId` last chose. */
    unattended?: boolean;
    /** A model already settled before this call (a conversation's): used as it is, if it can run the skill, and never remembered for anyone. */
    fixedModel?: string;
  },
) {
  // Nothing runs in a synthetic organization, whoever asks: this is the only door to paid model work.
  if ((await ctx.db.get(workspaceId))?.synthetic) throw userError(SYNTHETIC_WORDS, "not_allowed");
  if (checkCredit && !free) await assertCanSpend(ctx, workspaceId);
  requireWork(role);
  const project = projectId ? await ctx.db.get(projectId) : null;
  if (projectId && (!project || project.workspaceId !== workspaceId)) notFound();
  // A member starting a run on a client's project must be able to see that client.
  if (project) requireClientIn(ctx, project.clientId);
  const runClient = project ? project.clientId : clientId;
  if (project?.status === "archived") throw userError("This project is archived.");
  if (project?.latestRunId) {
    const latest = await ctx.db.get(project.latestRunId);
    if (latest?.status === "waiting") throw userError("This project has a run waiting for an answer. Answer it first.");
    if (latest && (latest.status === "queued" || latest.status === "running")) throw userError("This project already has a run in progress.");
  }
  // An older client may still send a renamed slug. Runs are always stored under the current one.
  const args = { ...input, agentSlug: currentAgentSlug(input.agentSlug) };
  if (args.skillSlug === TEST_SKILL && !devSkillsEnabled()) notFound();
  const skill = skillFor(args.skillSlug);
  if (!skill) throw userError("This work is not built yet.");
  if (skill.needsProject && !projectId) throw userError("Choose a research project first.");
  // The free session and work nobody started by hand run on the platform's route. Otherwise: the model picked
  // by hand, refused here if it cannot run this skill, else the one this person last chose for this kind of work.
  const modelChoice = free
    ? undefined
    : args.fixedModel !== undefined
      ? runnableChoice(args.fixedModel, skillNeeds(args.skillSlug))
      : await choiceFor(ctx, { workspaceId, userId: args.unattended ? undefined : userId, picked: args.model, needs: skillNeeds(args.skillSlug) });
  const agent = await ctx.db
    .query("agents")
    .withIndex("by_slug", (q) => q.eq("slug", args.agentSlug))
    .unique();
  if (!agent || agent.retired === true) notFound();
  if (!isAgentLive(agent)) throw userError(`${agent.name} is not available yet.`);
  const link = await ctx.db
    .query("workspaceAgents")
    .withIndex("by_workspace_agent", (q) => q.eq("workspaceId", workspaceId).eq("agentId", agent._id))
    .unique();
  if (!link || link.state === "off") throw userError(`Turn on the ${agent.name} first.`);
  if (skill.agentSlug !== agent.slug) notFound();
  const version = { slug: skill.slug, version: skill.version };
  const stopped = await lifecycleStop(ctx, { workspaceId, agentSlug: agent.slug, skill: version });
  if (stopped) throw userError(stopWords(stopped));
  const gate = await controls(ctx, workspaceId);
  // A dearer chosen model may spend more, in step with its price, and the spending limit is judged against that.
  const caps = await capsFor(ctx, { workspaceId, agentSlug: args.agentSlug, skillSlug: args.skillSlug, choice: modelChoice, mode: args.mode });
  // A first-package run is not held back by the organization's own day cap.
  const spent = packageId ? 0 : await daySpend(ctx, workspaceId, args.agentSlug, args.skillSlug, dayKey());
  const blocked = gate.paused || gate.halted || spent >= caps.maxCostCentsPerDay;
  // Work above the organization's spending limit waits for an Owner or Admin (lib/approvals.ts). The free session spends nothing.
  const spendApproval = free ? null : await requireSpendApproval(ctx, { workspaceId, role, skillSlug: args.skillSlug, clientId: runClient, maxCostCentsPerRun: caps.maxCostCentsPerRun });
  const id = await ctx.db.insert("agentRuns", {
    workspaceId: workspaceId,
    agentSlug: args.agentSlug,
    skillSlug: args.skillSlug,
    skillVersion: skill.version,
    lifecycle: await revisionsOf(ctx, workspaceId, agent.slug, version),
    status: blocked ? "stopped" : "queued",
    startedBy: userId,
    inputRef: project?._id ?? inputRef ?? args.skillSlug,
    ...(args.mode ? { mode: args.mode } : {}),
    ...(modelChoice ? { modelChoice } : {}),
    startedAt: Date.now(),
    finishedAt: blocked ? Date.now() : undefined,
    stopReason: blocked ? (gate.halted || gate.paused ? "cancelled" : "cap") : undefined,
    costCents: 0,
    inputTokens: 0,
    outputTokens: 0,
    ...(free ? { free: true } : {}),
    ...(free && packageId ? { packageId, ...(capCentsOverride !== undefined ? { capCentsOverride } : {}) } : {}),
    ...(runClient ? { clientId: runClient, ...(clientAnswers ? { clientAnswers } : {}) } : {}),
  });
  await writeAudit(ctx, {
    workspaceId: workspaceId,
    actorType: "user",
    actorId: userId,
    action: "run.started",
    subject: id,
    count: 0,
  });
  // One approval covers one run.
  if (spendApproval) await ctx.db.patch(spendApproval, { usedByRun: id });
  // Running locks the project's scope. Whether it is running now is read from its latest run.
  if (project) await ctx.db.patch(project._id, { status: "ready", latestRunId: id, updatedAt: Date.now() });
  if (!blocked) {
    await ctx.scheduler.runAfter(0, internal.runs.step, { runId: id });
    await ctx.scheduler.runAfter(caps.maxDurationMs, internal.runs.expire, { runId: id });
  }
  return id;
}

/** Work that exists but no screen offers (trend reading, the weekly plan): an agent starts it on its own schedule. */
function onlyOnSchedule(skillSlug: string) {
  const skill = skillFor(skillSlug);
  return Boolean(skill && !skill.devOnly) && !CATALOG.some((agent) => agent.skills.some((row) => row.slug === skillSlug));
}

export const start = workspaceMutation({
  args: {
    agentSlug: v.string(),
    skillSlug: v.string(),
    /** The research project this run works on. Collect steps save their sources to it. */
    projectId: v.optional(v.id("researchProjects")),
    /** Quality mode; thorough when missing. */
    mode: v.optional(v.union(v.literal("thorough"), v.literal("fast"))),
    /** The model family picked for this run: claude, gpt or gemini. Missing means the organization's default. */
    model: v.optional(v.string()),
  },
  handler: async (ctx, { projectId, ...input }) => {
    if (onlyOnSchedule(input.skillSlug)) notFound();
    // Work with no project is the organization's own, so it is not for someone who may not see that.
    if (!projectId) ctx.clients.require(undefined);
    return startRunFor(ctx, { workspaceId: ctx.workspaceId, userId: ctx.identity.subject, role: ctx.member.role, projectId, ...input });
  },
});

export const stop = workspaceMutation({
  args: { runId: v.id("agentRuns") },
  handler: async (ctx, args) => {
    requireWork(ctx.member.role);
    const run = await ctx.db.get(args.runId);
    if (!run || run.workspaceId !== ctx.workspaceId) notFound();
    if (!OPEN.has(run.status)) return { stopped: false };
    await stopRun(ctx, run, "halted", "stopped");
    return { stopped: true };
  },
});

/** Stops a run that is still open when its time cap runs out, whether or not anyone is watching. */
export const expire = internalMutation({
  args: { runId: v.id("agentRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run || !OPEN.has(run.status)) return null;
    // Waiting does not count against the time cap. A wait pushes the stop back by its length.
    if (run.status === "waiting") return null;
    const caps = await capsOfRun(ctx, run);
    const left = caps.maxDurationMs - (Date.now() - run.startedAt - (run.waitedMs ?? 0));
    if (left > 0) {
      await ctx.scheduler.runAfter(left, internal.runs.expire, { runId: run._id });
      return null;
    }
    await stopRun(ctx, run, "cap", "stopped");
    return null;
  },
});

/**
 * Every check that can stop a run happens here, before any model call or tool runs:
 * the starter's membership, pause, halt, every cap, and the model route. Then the skill
 * module names the next step; the runtime checks it against the skill's declared tools.
 */
/** A run's caps, raised only for a chosen model that will really run it. */
export async function capsOfRun(ctx: Pick<QueryCtx, "db">, run: Doc<"agentRuns">) {
  const caps = await capsFor(ctx, { workspaceId: run.workspaceId, agentSlug: run.agentSlug, skillSlug: run.skillSlug, choice: run.modelChoice, mode: run.mode });
  // A first-package run: its share of the package's limit (which may be above the skill's usual run cap, never past
  // the platform ceiling), and never stopped by the organization's day cap.
  if (run.packageId) {
    const share = run.capCentsOverride ?? caps.maxCostCentsPerRun;
    return { ...caps, maxCostCentsPerRun: Math.min(share, PLATFORM_CEILING.maxCostCentsPerRun), maxCostCentsPerDay: Number.MAX_SAFE_INTEGER };
  }
  return caps;
}

export const prepare = internalMutation({
  args: { runId: v.id("agentRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run || !OPEN.has(run.status)) return { done: true as const };
    // A waiting run makes no calls and runs no research until a person answers.
    if (run.status === "waiting") return { done: true as const };
    if (!(await starterActive(ctx, run))) {
      await stopRun(ctx, run, "cancelled", "stopped");
      return { done: true as const };
    }
    const gate = await controls(ctx, run.workspaceId);
    if (gate.paused || gate.halted) {
      await stopRun(ctx, run, "cancelled", "stopped");
      return { done: true as const };
    }
    // A chosen model that can no longer run this skill here (its family was switched off) is dropped from the
    // run: the platform's route runs from here on, under the plain caps, not the chosen model's raised ones.
    if (run.modelChoice !== undefined && !runnableChoice(run.modelChoice, skillNeeds(run.skillSlug))) {
      await ctx.db.patch(run._id, { modelChoice: undefined });
      run.modelChoice = undefined;
    }
    const caps = await capsOfRun(ctx, run);
    const steps = await stepCount(ctx, run);
    const spent = await daySpend(ctx, run.workspaceId, run.agentSlug, run.skillSlug, dayKey());
    const activeSince = run.startedAt + (run.waitedMs ?? 0);
    if (overCap({ caps, runCost: run.costCents, dayCost: spent, steps: steps.length, startedAt: activeSince, now: Date.now() })) {
      await stopRun(ctx, run, "cap", "stopped");
      return { done: true as const };
    }
    const index = steps.length;
    const idempotencyKey = `${run._id}:${index}`;
    // The dev flag can be turned off while a dev skill runs. The run then fails instead of guessing.
    const skill = skillFor(run.skillSlug);
    if (!skill) {
      await recordFailure(ctx, run, index, idempotencyKey, "skill_unavailable", "tool");
      return { done: true as const };
    }
    // A run finishes on the version it started on. When that version is gone it stops, rather than carry on under another.
    if (run.skillVersion !== undefined && run.skillVersion !== skill.version) {
      await recordFailure(ctx, run, index, idempotencyKey, "skill_version_changed", "tool");
      return { done: true as const };
    }
    // Archived, or changed, since this run was started. What it already made stays; nothing more is done.
    const stopped = await runStop(ctx, run);
    if (stopped) {
      await recordFailure(ctx, run, index, idempotencyKey, stopped.code, "tool");
      return { done: true as const };
    }
    const next = await skill.nextStep({
      db: ctx.db,
      run,
      steps: [...steps]
        .sort((a, b) => a.index - b.index)
        .map((step) => ({
          _id: step._id,
          index: step.index,
          kind: step.kind,
          toolSlug: step.toolSlug,
          status: step.status,
          resultCode: step.resultCode,
          resultId: step.resultId,
          phase: step.phase,
        })),
    });
    if (!next) {
      await stopRun(ctx, run, "done", "completed");
      return { done: true as const };
    }
    if (next.kind === "ask") {
      const question = skill.questions?.[next.questionKey];
      if (!question) {
        await recordFailure(ctx, run, index, idempotencyKey, "undeclared_question", "tool");
        return { done: true as const };
      }
      await askQuestion(ctx, run, index, idempotencyKey, next.questionKey, question, next.phase);
      return { done: true as const };
    }
    const phase = next.phase ? { phase: next.phase } : {};
    if (next.kind === "tool") assertDeclared(run.skillSlug, next.toolSlug);
    // Claude's web tools are tools too: a model step may use them only if the skill declared them.
    if (next.kind === "model" && next.webSearch) assertDeclared(run.skillSlug, "web.search");
    if (next.kind === "model" && next.webFetch) assertDeclared(run.skillSlug, "web.fetch");
    if (run.status === "queued") await ctx.db.patch(run._id, { status: "running" });
    if (next.kind === "tool" && isCollectTool(next.toolSlug)) {
      return { done: false as const, kind: "collect" as const, index, idempotencyKey, toolSlug: next.toolSlug, ...phase };
    }
    if (next.kind === "tool" && isActionTool(next.toolSlug)) {
      return { done: false as const, kind: "action" as const, index, idempotencyKey, toolSlug: next.toolSlug, ...phase };
    }
    if (next.kind === "tool") {
      return { done: false as const, kind: "tool" as const, index, idempotencyKey, toolSlug: next.toolSlug, ...phase };
    }
    // Fast mode runs research and writing on the faster route.
    const workKindRoute = run.mode === "fast" && (next.workKind === "research" || next.workKind === "write") ? "classify" : next.workKind;
    // The run's family decides, judged against everything the skill may ask of a model, so one run never
    // mixes families: where the family cannot run this skill here, the platform's route runs every step.
    const { route } = await resolveRoute(ctx, workKindRoute, run.modelChoice, skillNeeds(run.skillSlug));
    if (!route) {
      await recordFailure(ctx, run, index, idempotencyKey, "no_route", "model", NO_SPEND, 0, undefined, next.phase);
      return { done: true as const };
    }
    // A skill with a reserve never starts a call whose worst case would spend into it, unless the step may.
    if (skill.reserveCents !== undefined) {
      const worst = estimateCents(route, next.workKind, `${next.system ?? ""}${next.input}`, next.webSearch?.maxUses ?? 0);
      const allowed = caps.maxCostCentsPerRun - run.costCents - (next.useReserve ? 0 : skill.reserveCents);
      if (worst > allowed) {
        await ctx.db.insert("runSteps", {
          workspaceId: run.workspaceId,
          runId: run._id,
          index,
          idempotencyKey,
          kind: "note",
          workKind: next.workKind,
          status: "completed",
          durationMs: 0,
          inputTokens: 0,
          outputTokens: 0,
          resultCode: "over_budget",
          ...phase,
        });
        return { done: false as const, kind: "skipped" as const };
      }
    }
    return {
      done: false as const,
      kind: "model" as const,
      index,
      idempotencyKey,
      ...phase,
      route: {
        provider: route.provider,
        model: route.model,
        fallbackProvider: route.fallbackProvider,
        fallbackModel: route.fallbackModel,
      },
      workKind: next.workKind,
      modelInput: next.input,
      // Only the fields a step sets: Convex values cannot hold undefined.
      tools:
        next.webSearch || next.webFetch || next.outputSchema || next.system
          ? {
              ...(next.system ? { system: next.system } : {}),
              ...(next.webSearch ? { webSearch: next.webSearch } : {}),
              ...(next.webFetch ? { webFetch: next.webFetch } : {}),
              ...(next.outputSchema ? { outputSchema: next.outputSchema } : {}),
            }
          : null,
      // A step that reads the web may also read the files the business picked in Google Drive and granted to
      // this agent (googleDrive.ts), through two read tools. Organization work only: the files are not a client's.
      files: (next.webSearch || next.webFetch) && !run.clientId ? { workspaceId: run.workspaceId, agentSlug: run.agentSlug } : null,
    };
  },
});

async function recordFailure(
  ctx: MutationCtx,
  run: Doc<"agentRuns">,
  index: number,
  idempotencyKey: string,
  code: string,
  kind: "tool" | "model" = "model",
  spent: Spend = NO_SPEND,
  durationMs = 0,
  toolSlug?: string,
  phase?: string,
) {
  const stepId = await ctx.db.insert("runSteps", {
    workspaceId: run.workspaceId,
    runId: run._id,
    index,
    idempotencyKey,
    kind,
    ...(toolSlug ? { toolSlug } : {}),
    ...(phase ? { phase } : {}),
    status: "failed",
    durationMs,
    inputTokens: spent.inputTokens,
    outputTokens: spent.outputTokens,
    resultCode: code,
  });
  if (OPEN.has(run.status)) await stopRun(ctx, run, "error", "failed");
  return stepId;
}

/**
 * Adds what a model call was billed to the run and to today's counter, and returns the new totals.
 * The counter is the skill's own when the skill has its own caps, otherwise the agent's.
 */
async function charge(ctx: MutationCtx, run: Doc<"agentRuns">, spent: Spend, model?: string) {
  // The first package is our cost: it does not use up the organization's own day caps.
  const dayCost = run.packageId ? 0 : await addDaySpend(ctx, run.workspaceId, run.agentSlug, run.skillSlug, dayKey(), spent.costCents);
  // The free session is on Vistrial: its cost is kept on the run and the day's counter, never charged as credits.
  if (!run.free) await chargeUsage(ctx, { workspaceId: run.workspaceId, costCents: spent.costCents, source: "run", ref: run._id, model });
  const runCost = run.costCents + spent.costCents;
  await ctx.db.patch(run._id, {
    costCents: runCost,
    inputTokens: run.inputTokens + spent.inputTokens,
    outputTokens: run.outputTokens + spent.outputTokens,
  });
  return { runCost, dayCost };
}

async function findStep(ctx: QueryCtx, run: Doc<"agentRuns">, idempotencyKey: string) {
  return ctx.db
    .query("runSteps")
    .withIndex("by_workspace_idempotency", (q) => q.eq("workspaceId", run.workspaceId).eq("idempotencyKey", idempotencyKey))
    .unique();
}

/**
 * Marks a run failed after a step errored. Codes only, no provider text. A model call that failed
 * but was billed (a refusal) is still counted, even when the run was stopped while the call was out.
 */
export const fail = internalMutation({
  args: {
    runId: v.id("agentRuns"),
    index: v.number(),
    idempotencyKey: v.string(),
    code: v.string(),
    kind: v.union(v.literal("tool"), v.literal("model")),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    costCents: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    /** The tool that failed, so the run page can name it. */
    toolSlug: v.optional(v.string()),
    phase: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) return null;
    if (await findStep(ctx, run, args.idempotencyKey)) return null;
    const spent = {
      inputTokens: args.inputTokens ?? 0,
      outputTokens: args.outputTokens ?? 0,
      costCents: args.costCents ?? 0,
    };
    const billed = spent.costCents > 0 || spent.inputTokens > 0 || spent.outputTokens > 0;
    if (!billed && !OPEN.has(run.status)) return null;
    if (billed) await charge(ctx, run, spent);
    const current = (await ctx.db.get(run._id)) ?? run;
    const stepId = await recordFailure(
      ctx,
      current,
      args.index,
      args.idempotencyKey,
      args.code,
      args.kind,
      spent,
      args.durationMs ?? 0,
      args.toolSlug,
      args.phase,
    );
    if (billed) {
      await writeAudit(ctx, {
        workspaceId: run.workspaceId,
        actorType: "system",
        actorId: "runtime",
        action: "run.model",
        subject: stepId,
        count: spent.costCents,
      });
    }
    return null;
  },
});

/** The tool's effect and its step marker commit together, so a retry can never repeat the effect. */
export const commitTool = internalMutation({
  args: { runId: v.id("agentRuns"), idempotencyKey: v.string(), index: v.number(), toolSlug: v.string(), phase: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) notFound();
    const prior = await ctx.db
      .query("runSteps")
      .withIndex("by_workspace_idempotency", (q) => q.eq("workspaceId", run.workspaceId).eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (prior) return { status: run.status };
    if (!OPEN.has(run.status)) return { status: run.status };
    assertDeclared(run.skillSlug, args.toolSlug);
    const steps = await stepCount(ctx, run);
    // Asked again here, in the same transaction as the tool's own effect.
    const stopped = await runStop(ctx, run);
    if (stopped) {
      await recordFailure(ctx, run, args.index, args.idempotencyKey, stopped.code, "tool", NO_SPEND, 0, args.toolSlug, args.phase);
      return { status: "failed" as const };
    }

    const phase = args.phase ? { phase: args.phase } : {};
    const handler = mutationTools()[args.toolSlug];
    if (handler) {
      // A code-only tool: it reads and writes the database, never the network or a model.
      const outcome = await handler(ctx, run, [...steps].sort((a, b) => a.index - b.index));
      if (outcome.failCode) {
        await recordFailure(ctx, run, args.index, args.idempotencyKey, outcome.failCode, "tool", NO_SPEND, 0, args.toolSlug, args.phase);
        return { status: "failed" as const };
      }
      const stepId = await ctx.db.insert("runSteps", {
        workspaceId: run.workspaceId,
        runId: run._id,
        index: args.index,
        idempotencyKey: args.idempotencyKey,
        kind: "tool",
        toolSlug: args.toolSlug,
        status: "completed",
        durationMs: 1,
        inputTokens: 0,
        outputTokens: 0,
        resultCode: outcome.resultCode ?? "ok",
        ...(outcome.resultId ? { resultId: outcome.resultId } : {}),
        ...phase,
      });
      if (outcome.artifact) {
        await ctx.db.insert("runArtifacts", {
          workspaceId: run.workspaceId,
          runId: run._id,
          stepId,
          kind: outcome.artifact.kind,
          byteSize: new TextEncoder().encode(outcome.artifact.body).byteLength,
          body: outcome.artifact.body,
        });
      }
      return { status: "running" as const };
    }

    let resultId: string;
    if (args.toolSlug === "profile.read") {
      const confirmed = await ctx.db
        .query("profileVersions")
        .withIndex("by_workspace_status", (q) => q.eq("workspaceId", run.workspaceId).eq("status", "confirmed"))
        .order("desc")
        .first();
      if (!confirmed) {
        await ctx.db.insert("runSteps", {
          workspaceId: run.workspaceId,
          runId: run._id,
          index: args.index,
          idempotencyKey: args.idempotencyKey,
          kind: "tool",
          toolSlug: args.toolSlug,
          status: "failed",
          durationMs: 0,
          inputTokens: 0,
          outputTokens: 0,
          resultCode: "no_confirmed_profile",
          ...phase,
        });
        await stopRun(ctx, run, "error", "failed");
        return { status: "failed" as const };
      }
      resultId = confirmed._id;
    } else if (args.toolSlug === "test.echo") {
      resultId = "echo";
    } else if (args.toolSlug === "asset.create") {
      const readStep = steps.find((step) => step.toolSlug === "profile.read" && step.status === "completed");
      const claims = [
        {
          claimKey: "profile",
          statement: "The confirmed profile was read.",
          sourceId: readStep?.resultId,
          fetchedAt: Date.now(),
        },
      ];
      assertClaims(claims);
      await assertSourcesExist(ctx, run.workspaceId, claims);
      // The skill says what it hands back. assertDeclared above already proved the skill exists.
      const output = skillFor(run.skillSlug)!.output;
      if (!output) return { status: "failed" as const };
      const assetId = await ctx.db.insert("assets", {
        workspaceId: run.workspaceId,
        kind: output.assetKind,
        title: output.title,
        status: "draft",
        currentVersion: 1,
        createdByRun: run._id,
        createdAt: Date.now(),
      });
      const versionId = await ctx.db.insert("assetVersions", {
        workspaceId: run.workspaceId,
        assetId,
        version: 1,
        body: "ok",
        createdBy: "agent",
      });
      for (const claim of claims) {
        await ctx.db.insert("evidence", {
          workspaceId: run.workspaceId,
          assetVersionId: versionId,
          claimKey: claim.claimKey,
          statement: claim.statement,
          sourceId: claim.sourceId,
          fetchedAt: claim.fetchedAt,
        });
      }
      resultId = assetId;
    } else {
      throw new Error("That tool is not declared for this skill.");
    }

    const stepId = await ctx.db.insert("runSteps", {
      workspaceId: run.workspaceId,
      runId: run._id,
      index: args.index,
      idempotencyKey: args.idempotencyKey,
      kind: "tool",
      toolSlug: args.toolSlug,
      status: "completed",
      durationMs: 1,
      inputTokens: 0,
      outputTokens: 0,
      resultCode: "ok",
      resultId,
      ...phase,
    });
    if (args.toolSlug === "test.echo") {
      const body = wrapUntrusted(INJECTION_FIXTURE);
      await ctx.db.insert("runArtifacts", {
        workspaceId: run.workspaceId,
        runId: run._id,
        stepId,
        kind: "tool",
        byteSize: new TextEncoder().encode(body).byteLength,
        body,
      });
    }
    return { status: "running" as const };
  },
});

/**
 * Records a model call that already happened. The cost is always counted, even when the run
 * was paused or capped while the call was out, and the run then stops for that reason.
 */
export const commitModel = internalMutation({
  args: {
    runId: v.id("agentRuns"),
    idempotencyKey: v.string(),
    index: v.number(),
    text: v.string(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    costCents: v.number(),
    provider: v.string(),
    model: v.string(),
    workKind: v.optional(v.string()),
    /** Wall time of the model call, measured in the action around it. */
    durationMs: v.optional(v.number()),
    webSearches: v.optional(v.number()),
    webFetches: v.optional(v.number()),
    /** Sources the web tools found, as JSON: URLs, titles and short cited lines. Saved as its own record. */
    sources: v.optional(v.string()),
    phase: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) notFound();
    if (await findStep(ctx, run, args.idempotencyKey)) return { status: run.status };

    const { runCost: nextCost, dayCost: nextDay } = await charge(ctx, run, {
      inputTokens: args.inputTokens,
      outputTokens: args.outputTokens,
      costCents: args.costCents,
    }, args.model);
    // Which model made this run's work, kept as it runs: the one that wrote, else the first one that ran.
    if (args.workKind === "write" || !run.madeWith) await ctx.db.patch(run._id, { madeWith: { provider: args.provider, model: args.model } });
    const stepId = await ctx.db.insert("runSteps", {
      workspaceId: run.workspaceId,
      runId: run._id,
      index: args.index,
      idempotencyKey: args.idempotencyKey,
      kind: "model",
      modelRoute: `${args.provider}/${args.model}`,
      workKind: args.workKind,
      status: "completed",
      durationMs: args.durationMs ?? 0,
      webSearches: args.webSearches,
      webFetches: args.webFetches,
      inputTokens: args.inputTokens,
      outputTokens: args.outputTokens,
      resultCode: "ok",
      resultId: `${args.provider}/${args.model}`,
      ...(args.phase ? { phase: args.phase } : {}),
    });
    await ctx.db.insert("runArtifacts", {
      workspaceId: run.workspaceId,
      runId: run._id,
      stepId,
      kind: "model",
      byteSize: new TextEncoder().encode(args.text).byteLength,
      body: args.text,
    });
    if (args.sources) {
      await ctx.db.insert("runArtifacts", {
        workspaceId: run.workspaceId,
        runId: run._id,
        stepId,
        kind: "sources",
        byteSize: new TextEncoder().encode(args.sources).byteLength,
        body: args.sources,
      });
    }
    await writeAudit(ctx, {
      workspaceId: run.workspaceId,
      actorType: "system",
      actorId: "runtime",
      action: "run.model",
      subject: stepId,
      count: args.costCents,
    });

    const current = { ...run, costCents: nextCost };
    if (!OPEN.has(run.status)) return { status: run.status };
    const gate = await controls(ctx, run.workspaceId);
    if (gate.paused || gate.halted) {
      await stopRun(ctx, current, "cancelled", "stopped", nextCost);
      return { status: "stopped" as const };
    }
    const caps = await capsOfRun(ctx, run);
    const steps = await stepCount(ctx, run);
    if (overCap({ caps, runCost: nextCost, dayCost: nextDay, steps: steps.length, startedAt: run.startedAt, now: Date.now() })) {
      await stopRun(ctx, current, "cap", "stopped", nextCost);
      return { status: "stopped" as const };
    }
    return { status: "running" as const };
  },
});

/**
 * Records a network tool that already ran (the page reader). What it cost is always counted, like a model
 * call, and the run then stops if a pause, a halt or a cap says so. The tool reports a code, never page text.
 */
export const commitAction = internalMutation({
  args: {
    runId: v.id("agentRuns"),
    idempotencyKey: v.string(),
    index: v.number(),
    toolSlug: v.string(),
    resultCode: v.string(),
    resultId: v.optional(v.string()),
    costCents: v.number(),
    durationMs: v.number(),
    phase: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) notFound();
    if (await findStep(ctx, run, args.idempotencyKey)) return { status: run.status };
    assertDeclared(run.skillSlug, args.toolSlug);
    const { runCost, dayCost } = await charge(ctx, run, { inputTokens: 0, outputTokens: 0, costCents: Math.max(0, args.costCents) });
    await ctx.db.insert("runSteps", {
      workspaceId: run.workspaceId,
      runId: run._id,
      index: args.index,
      idempotencyKey: args.idempotencyKey,
      kind: "tool",
      toolSlug: args.toolSlug,
      status: "completed",
      durationMs: args.durationMs,
      inputTokens: 0,
      outputTokens: 0,
      resultCode: args.resultCode.slice(0, 60),
      ...(args.resultId ? { resultId: args.resultId } : {}),
      ...(args.phase ? { phase: args.phase } : {}),
    });
    if (!OPEN.has(run.status)) return { status: run.status };
    const current = { ...run, costCents: runCost };
    const gate = await controls(ctx, run.workspaceId);
    if (gate.paused || gate.halted) {
      await stopRun(ctx, current, "cancelled", "stopped", runCost);
      return { status: "stopped" as const };
    }
    const caps = await capsOfRun(ctx, run);
    const steps = await stepCount(ctx, run);
    if (overCap({ caps, runCost, dayCost, steps: steps.length, startedAt: run.startedAt + (run.waitedMs ?? 0), now: Date.now() })) {
      await stopRun(ctx, current, "cap", "stopped", runCost);
      return { status: "stopped" as const };
    }
    return { status: "running" as const };
  },
});

/** The project a run works on, when its input is a project in the run's workspace. */
async function runProject(ctx: QueryCtx, run: Doc<"agentRuns">) {
  const id = ctx.db.normalizeId("researchProjects", run.inputRef);
  const project = id ? await ctx.db.get(id) : null;
  return project && project.workspaceId === run.workspaceId ? project : null;
}

const KNOWN_PLATFORMS: Platform[] = ["youtube", "tiktok", "instagram", "metaAdLibrary"];

/**
 * What a collect step works from: the project's scope, the web tools' results from this run's model steps
 * (newest first), and links the project already holds per platform. Null when the run has no project.
 */
export const collectInput = internalQuery({
  args: { runId: v.id("agentRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) return null;
    const project = await runProject(ctx, run);
    if (!project) return null;
    const artifacts = await ctx.db
      .query("runArtifacts")
      .withIndex("by_workspace_run", (q) => q.eq("workspaceId", run.workspaceId).eq("runId", run._id))
      .order("desc")
      .take(200);
    const webResults = artifacts.filter((row) => row.kind === "sources" && row.body).map((row) => row.body!);
    const knownUrls: Partial<Record<Platform, string[]>> = {};
    for (const platform of KNOWN_PLATFORMS) {
      const rows = await ctx.db
        .query("sourceRefs")
        .withIndex("by_workspace_project_platform", (q) =>
          q.eq("workspaceId", run.workspaceId).eq("projectId", project._id).eq("platform", platform),
        )
        .order("desc")
        .take(50);
      knownUrls[platform] = rows.map((row) => row.url);
    }
    return {
      scope: {
        market: project.market,
        geography: project.geography,
        competitors: project.competitors,
        platforms: project.platforms,
        suppliedUrls: project.suppliedUrls,
      },
      webResults,
      knownUrls,
    };
  },
});

const COLLECT_CODE = { available: "ok", partial: "partial", unavailable: "unavailable", awaitingAuthorization: "awaiting_authorization" } as const;

/**
 * Saves what one adapter found: the adapter's result as the raw record, each source on the project (the
 * same page once), and the adapter's status for this run. The step marker commits with them. An adapter
 * that could not reach its source still completes its step: the status says why, and the run goes on.
 */
export const commitCollect = internalMutation({
  args: {
    runId: v.id("agentRuns"),
    idempotencyKey: v.string(),
    index: v.number(),
    toolSlug: v.string(),
    result: collectResult,
    durationMs: v.number(),
    phase: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) notFound();
    if (await findStep(ctx, run, args.idempotencyKey)) return { status: run.status };
    if (!OPEN.has(run.status)) return { status: run.status };
    assertDeclared(run.skillSlug, args.toolSlug);
    const project = await runProject(ctx, run);
    if (!project) {
      await recordFailure(ctx, run, args.index, args.idempotencyKey, "no_project", "tool", NO_SPEND, 0, args.toolSlug);
      return { status: "failed" as const };
    }
    const stepId = await ctx.db.insert("runSteps", {
      workspaceId: run.workspaceId,
      runId: run._id,
      index: args.index,
      idempotencyKey: args.idempotencyKey,
      kind: "tool",
      toolSlug: args.toolSlug,
      status: "completed",
      durationMs: args.durationMs,
      inputTokens: 0,
      outputTokens: 0,
      resultCode: COLLECT_CODE[args.result.state],
      ...(args.phase ? { phase: args.phase } : {}),
    });
    const body = JSON.stringify(args.result);
    const artifactId = await ctx.db.insert("runArtifacts", {
      workspaceId: run.workspaceId,
      runId: run._id,
      stepId,
      kind: "tool",
      byteSize: new TextEncoder().encode(body).byteLength,
      body,
    });
    let saved = 0;
    const now = Date.now();
    for (const source of args.result.sources) {
      try {
        await saveSourceRef(ctx, { ...source, workspaceId: run.workspaceId, projectId: project._id, runId: run._id, artifactId, observedAt: now });
        saved++;
      } catch {
        // A link that is not a public address is left out. The adapter's raw record still shows it was found.
      }
    }
    const statusId = await setSourceStatus(ctx, {
      workspaceId: run.workspaceId,
      runId: run._id,
      projectId: project._id,
      platform: args.result.platform,
      state: args.result.state,
      reasonCode: args.result.reasonCode,
      found: saved,
    });
    await ctx.db.patch(stepId, { resultId: statusId });
    return { status: "running" as const };
  },
});

/** Seven days with no answer turns a waiting run into Needs Input, Timed Out (doctrine D8). */
export const ANSWER_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Puts a run in waiting on one question and schedules its guarded timeout. Nothing else runs meanwhile. */
async function askQuestion(
  ctx: MutationCtx,
  run: Doc<"agentRuns">,
  index: number,
  idempotencyKey: string,
  questionKey: string,
  question: string,
  phase?: string,
) {
  const askedAt = Date.now();
  const questionId = `${run._id}:${index}:${askedAt.toString(36)}`;
  await ctx.db.insert("runSteps", {
    workspaceId: run.workspaceId,
    runId: run._id,
    index,
    idempotencyKey,
    kind: "note",
    status: "completed",
    durationMs: 0,
    inputTokens: 0,
    outputTokens: 0,
    resultCode: "waiting_for_user",
    resultId: questionKey,
    ...(phase ? { phase } : {}),
  });
  await openQuestion(ctx, run, { questionId, questionKey, question, askedAt });
}

async function openQuestion(ctx: MutationCtx, run: Doc<"agentRuns">, waitingFor: NonNullable<Doc<"agentRuns">["waitingFor"]>) {
  await ctx.db.patch(run._id, { status: "waiting", waitingFor, needsInputReason: undefined });
  await ctx.scheduler.runAfter(ANSWER_WINDOW_MS, internal.runs.askTimeout, { runId: run._id, questionId: waitingFor.questionId });
  await writeAudit(ctx, {
    workspaceId: run.workspaceId,
    actorType: "system",
    actorId: "runtime",
    action: "run.asked",
    subject: run._id,
  });
  await runChanged(ctx, run._id);
}

/**
 * Fires seven days after a question. It changes the run only if the run is still waiting on that same
 * question; a run that resumed, finished, or waits on a newer question is left alone.
 */
export const askTimeout = internalMutation({
  args: { runId: v.id("agentRuns"), questionId: v.string() },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run || run.status !== "waiting" || run.waitingFor?.questionId !== args.questionId) return null;
    await ctx.db.patch(run._id, {
      status: "needsInput",
      needsInputReason: "timedOut",
      waitedMs: (run.waitedMs ?? 0) + (Date.now() - run.waitingFor.askedAt),
    });
    return null;
  },
});

/**
 * An Owner, Admin or Member answers the question a run is waiting on. The answer is saved as a verified business
 * fact, because the person stated it, and the run picks up where it stopped. An answer about a client stays on
 * the client's run: a fact is about the organization, and every member can read it.
 */
export const answer = workspaceMutation({
  args: { runId: v.id("agentRuns"), questionId: v.string(), answer: v.string() },
  handler: async (ctx, args) => {
    requireWork(ctx.member.role);
    const run = await ctx.db.get(args.runId);
    if (!run || run.workspaceId !== ctx.workspaceId) notFound();
    if (run.status !== "waiting" || run.waitingFor?.questionId !== args.questionId) {
      throw userError("That question has already been answered or has changed.");
    }
    if (run.clientId) {
      const value = cleanFactValue(args.answer);
      await ctx.db.patch(run._id, { clientAnswers: { ...run.clientAnswers, [run.waitingFor.questionKey]: value } });
    } else {
      await writeFact(ctx, {
        workspaceId: ctx.workspaceId,
        factKey: run.waitingFor.questionKey,
        value: args.answer,
        sourceType: "owner",
        sourceReference: `run:${run._id}`,
        recordedBy: ctx.identity.subject,
        verifiedBy: ctx.identity.subject,
      });
    }
    await ctx.db.patch(run._id, {
      status: "running",
      waitingFor: undefined,
      waitedMs: (run.waitedMs ?? 0) + (Date.now() - run.waitingFor.askedAt),
    });
    await writeAudit(ctx, {
      workspaceId: ctx.workspaceId,
      actorType: "user",
      actorId: ctx.identity.subject,
      action: "run.answered",
      subject: run._id,
    });
    await ctx.scheduler.runAfter(0, internal.runs.step, { runId: run._id });
    return null;
  },
});

/** Reopens a run that timed out waiting. It asks the same question again, with a new id and a new seven days. */
export const resume = workspaceMutation({
  args: { runId: v.id("agentRuns") },
  handler: async (ctx, args) => {
    requireWork(ctx.member.role);
    const run = await ctx.db.get(args.runId);
    if (!run || run.workspaceId !== ctx.workspaceId) notFound();
    if (run.status !== "needsInput" || !run.waitingFor) throw userError("This run is not waiting for input.");
    const askedAt = Date.now();
    await openQuestion(ctx, run, { ...run.waitingFor, questionId: `${run._id}:resume:${askedAt.toString(36)}`, askedAt });
    return null;
  },
});

/** Runs one step, then schedules the next. Nothing depends on a browser staying open. */
export const step = internalAction({
  args: { runId: v.id("agentRuns") },
  handler: async (ctx, args): Promise<null> => {
    const plan = await ctx.runMutation(internal.runs.prepare, { runId: args.runId });
    if (plan.done) return null;
    const phase = "phase" in plan && plan.phase ? { phase: plan.phase } : {};
    let status: string;
    if (plan.kind === "skipped") {
      status = "running";
    } else if (plan.kind === "model") {
      let result;
      let web: { webSearches: number; webFetches: number; sources: string } | null = null;
      // Date.now() advances inside an action, so this is the real time the call took.
      const began = Date.now();
      try {
        if (plan.tools) {
          const files = plan.files ? await ctx.runQuery(internal.googleDrive.forAgent, plan.files) : [];
          const clientTools = driveTools(files);
          const answer = await completeWithTools(plan.route, plan.workKind, {
            input: plan.modelInput,
            system: plan.tools.system,
            webSearch: plan.tools.webSearch,
            webFetch: plan.tools.webFetch,
            outputSchema: plan.tools.outputSchema,
            ...(clientTools.length ? { clientTools } : {}),
          });
          result = { ...answer, text: answer.output === null ? answer.text : JSON.stringify(answer.output) };
          web = {
            webSearches: answer.webSearches,
            webFetches: answer.webFetches,
            sources: JSON.stringify({ sources: answer.sources, citations: answer.citations }),
          };
        } else {
          result = await complete(plan.route, plan.workKind, plan.modelInput);
        }
      } catch (error) {
        const failed = error instanceof ModelError ? error : new ModelError("provider_error", false);
        await ctx.runMutation(internal.runs.fail, {
          runId: args.runId,
          index: plan.index,
          idempotencyKey: plan.idempotencyKey,
          code: failed.code,
          kind: "model",
          durationMs: Date.now() - began,
          ...failed.spent,
          ...phase,
        });
        return null;
      }
      const durationMs = Date.now() - began;
      ({ status } = await ctx.runMutation(internal.runs.commitModel, {
        runId: args.runId,
        idempotencyKey: plan.idempotencyKey,
        index: plan.index,
        text: result.text,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        costCents: result.costCents,
        provider: result.provider,
        model: result.model,
        workKind: plan.workKind,
        durationMs,
        ...(web ?? {}),
        ...phase,
      }));
    } else if (plan.kind === "collect") {
      const input = await ctx.runQuery(internal.runs.collectInput, { runId: args.runId });
      if (!input) {
        await ctx.runMutation(internal.runs.fail, {
          runId: args.runId,
          index: plan.index,
          idempotencyKey: plan.idempotencyKey,
          code: "no_project",
          kind: "tool",
          toolSlug: plan.toolSlug,
          ...phase,
        });
        return null;
      }
      const began = Date.now();
      const collected = await runAdapter(plan.toolSlug, input, liveEnv());
      ({ status } = await ctx.runMutation(internal.runs.commitCollect, {
        runId: args.runId,
        idempotencyKey: plan.idempotencyKey,
        index: plan.index,
        toolSlug: plan.toolSlug,
        result: collected,
        durationMs: Date.now() - began,
        ...phase,
      }));
    } else if (plan.kind === "action") {
      const began = Date.now();
      try {
        // Action tools run in Node: the landing page reader, and a Playbook study's website pages and videos.
        const done: { resultCode: string; resultId?: string; costCents: number } =
          plan.toolSlug === "pbs.read"
            ? await ctx.runAction(internal.playbookStudyActions.readNext, { runId: args.runId })
            : await ctx.runAction(internal.landingTeardownActions.readNext, { runId: args.runId });
        ({ status } = await ctx.runMutation(internal.runs.commitAction, {
          runId: args.runId,
          idempotencyKey: plan.idempotencyKey,
          index: plan.index,
          toolSlug: plan.toolSlug,
          resultCode: done.resultCode,
          ...(done.resultId ? { resultId: done.resultId } : {}),
          costCents: done.costCents,
          durationMs: Date.now() - began,
          ...phase,
        }));
      } catch {
        await ctx.runMutation(internal.runs.fail, {
          runId: args.runId,
          index: plan.index,
          idempotencyKey: plan.idempotencyKey,
          code: "tool_error",
          kind: "tool",
          durationMs: Date.now() - began,
          toolSlug: plan.toolSlug,
          ...phase,
        });
        return null;
      }
    } else {
      try {
        ({ status } = await ctx.runMutation(internal.runs.commitTool, {
          runId: args.runId,
          idempotencyKey: plan.idempotencyKey,
          index: plan.index,
          toolSlug: plan.toolSlug,
          ...phase,
        }));
      } catch {
        await ctx.runMutation(internal.runs.fail, {
          runId: args.runId,
          index: plan.index,
          idempotencyKey: plan.idempotencyKey,
          code: "tool_error",
          kind: "tool",
          toolSlug: plan.toolSlug,
          ...phase,
        });
        return null;
      }
    }
    if (status === "running") await ctx.scheduler.runAfter(0, internal.runs.step, { runId: args.runId });
    return null;
  },
});

export const applyDeclared = internalMutation({
  args: { skillSlug: v.string(), toolSlug: v.string() },
  handler: async (_ctx, args) => {
    assertDeclared(args.skillSlug, args.toolSlug);
    return true;
  },
});
