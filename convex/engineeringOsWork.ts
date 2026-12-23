/**
 * Carries out work in a synthetic workspace, in the same steps real agent work takes: claimed, worked out, filed,
 * answered. All internal. The filing cabinet is pretend and there is no model, provider or network anywhere in it.
 *
 * Every step that starts something asks `mayRunWork` again in its own transaction: the person, the access grant, the
 * switch, the stops, the exact version, the binding, and that nothing was archived or changed since it was asked for.
 */
import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, type MutationCtx } from "./_generated/server";
import { lifecycleKind, lifecycleRow, revisionsOf } from "./lib/agentLifecycle";
import { inputProblem, outputProblem } from "./lib/engineeringOs/contracts";
import { backendEnvironment } from "./lib/engineeringOs/environment";
import { mayRunWork, queueWork, type WorkRequest } from "./lib/engineeringOs/eligibility";
import { subjectOf, tidy } from "./lib/engineeringOs/lifecycle";
import { REGISTRY, findContract } from "./lib/engineeringOs/registry";
import { exampleInput, produce } from "./lib/engineeringOs/transfers";

type Work = Doc<"engineeringOsWork">;

/** Puts work in the queue if it may run now. Nothing is stored for a refusal. */
export async function enqueue(ctx: MutationCtx, request: WorkRequest, from: Pick<Work, "origin" | "clientId" | "parentId" | "triggerId">, file: boolean) {
  const queued = await queueWork(ctx, request);
  if (!queued.ok) return queued;
  const workId = await ctx.db.insert("engineeringOsWork", {
    workspaceId: request.workspaceId,
    fixtureId: request.fixtureId,
    roleId: request.roleId,
    skillSlug: request.skillSlug,
    version: request.version,
    ...from,
    payload: JSON.stringify(request.payload),
    ticket: queued.ticket,
    status: "queued",
    attempt: 1,
    filing: { state: file ? "unsent" : "none" },
    requestedBy: request.userId,
    createdAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.engineeringOsWork.dispatch, { workId });
  return { ok: true as const, workId };
}

/** Whether this work may go on. Work with no ticket is history and never runs. */
async function check(ctx: MutationCtx, row: Work): Promise<{ run: true } | { run: false; reason: string }> {
  return row.ticket ? mayRunWork(ctx, row.ticket, JSON.parse(row.payload)) : { run: false, reason: "no_ticket" };
}

const cancelled = (row: Work): Work["filing"] => (row.filing.state === "unsent" ? { state: "cancelled", at: Date.now() } : row.filing);

export const claim = internalMutation({
  args: { workId: v.id("engineeringOsWork") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.workId);
    if (!row || row.status !== "queued") return null;
    const may = await check(ctx, row);
    if (!may.run) {
      await ctx.db.patch(row._id, { status: "blocked", reason: may.reason, finishedAt: Date.now(), filing: cancelled(row) });
      return null;
    }
    await ctx.db.patch(row._id, { status: "running" });
    return { roleId: row.roleId, skillSlug: row.skillSlug, version: row.version!, payload: row.payload, attempt: row.attempt };
  },
});

/** Keeps the result. If the work was stopped meanwhile it is kept as history only, and nothing follows from it. */
export const finish = internalMutation({
  args: { workId: v.id("engineeringOsWork"), attempt: v.number(), output: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ file: boolean }> => {
    const row = await ctx.db.get(args.workId);
    if (!row || row.status !== "running" || row.attempt !== args.attempt) return { file: false };
    const now = Date.now();
    if (args.output === undefined) {
      await ctx.db.patch(row._id, { status: "failed", reason: "invalid_result", finishedAt: now });
      return { file: false };
    }
    const may = await check(ctx, row);
    if (!may.run) {
      await ctx.db.patch(row._id, { status: "done", output: args.output, keptAsHistory: true, reason: may.reason, finishedAt: now, filing: cancelled(row) });
      return { file: false };
    }
    const file = row.filing.state === "unsent";
    await ctx.db.patch(row._id, { output: args.output, ...(file ? {} : { status: "done", finishedAt: now }) });
    return { file };
  },
});

/** The last look before something leaves. Marked as handed over in the same transaction, so it is never handed over twice. */
export const submit = internalMutation({
  args: { workId: v.id("engineeringOsWork") },
  handler: async (ctx, args): Promise<{ key: string } | null> => {
    const row = await ctx.db.get(args.workId);
    if (!row || row.status !== "running" || row.output === undefined || row.filing.state !== "unsent") return null;
    const may = await check(ctx, row);
    if (!may.run) {
      await ctx.db.patch(row._id, { status: "done", keptAsHistory: true, reason: may.reason, finishedAt: Date.now(), filing: cancelled(row) });
      return null;
    }
    await ctx.db.patch(row._id, { filing: { state: "submitted", at: Date.now() } });
    return { key: row._id };
  },
});

/** The cabinet's answer, whenever it comes. It records what happened and starts nothing, even for an archived agent. */
export const receipt = internalMutation({
  args: { workId: v.id("engineeringOsWork"), receipt: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.workId);
    if (!row || (row.filing.state !== "submitted" && row.filing.state !== "unknown")) return { recorded: false };
    await ctx.db.patch(row._id, { filing: { state: "confirmed", receipt: args.receipt.slice(0, 200), at: Date.now() }, ...(row.status === "running" ? { status: "done" as const, finishedAt: Date.now() } : {}) });
    return { recorded: true };
  },
});

/** A pretend filing cabinet. It reaches nothing. */
const pretendToFile = (key: string) => `pretend-file:${key}`;

export const dispatch = internalAction({
  args: { workId: v.id("engineeringOsWork") },
  handler: async (ctx, args): Promise<null> => {
    const job = await ctx.runMutation(internal.engineeringOsWork.claim, args);
    if (!job) return null;
    const contract = findContract(REGISTRY, job.skillSlug, job.version);
    const result = contract.ok ? produce(job.roleId, contract.found, JSON.parse(job.payload)) : undefined;
    const good = contract.ok && result !== undefined && outputProblem(contract.found, result) === null;
    const { file } = await ctx.runMutation(internal.engineeringOsWork.finish, { workId: args.workId, attempt: job.attempt, ...(good ? { output: JSON.stringify(result) } : {}) });
    const handed = file ? await ctx.runMutation(internal.engineeringOsWork.submit, args) : null;
    if (handed) await ctx.runMutation(internal.engineeringOsWork.receipt, { workId: args.workId, receipt: pretendToFile(handed.key) });
    return null;
  },
});

/** Tries failed work again, on the same ticket and version. Never when it was handed over and the answer is not known. */
export const retry = internalMutation({
  args: { workId: v.id("engineeringOsWork") },
  handler: async (ctx, args): Promise<{ retried: boolean; reason?: string }> => {
    const row = await ctx.db.get(args.workId);
    if (!row || row.status !== "failed") return { retried: false, reason: "not_failed" };
    if (row.filing.state !== "none" && row.filing.state !== "unsent") return { retried: false, reason: "already_filed" };
    const may = await check(ctx, row);
    if (!may.run) {
      await ctx.db.patch(row._id, { status: "blocked", reason: may.reason, filing: cancelled(row) });
      return { retried: false, reason: may.reason };
    }
    await ctx.db.patch(row._id, { status: "queued", reason: undefined, finishedAt: undefined, attempt: row.attempt + 1 });
    await ctx.scheduler.runAfter(0, internal.engineeringOsWork.dispatch, { workId: row._id });
    return { retried: true };
  },
});

/** One agent hands work to another. Both must be allowed: the parent to be running, the child to do this. */
export const delegate = internalMutation({
  args: { parentId: v.id("engineeringOsWork"), roleId: v.string(), skillSlug: v.string(), version: v.number() },
  handler: async (ctx, args): Promise<{ ok: true; workId: Id<"engineeringOsWork"> } | { ok: false; reason: string }> => {
    const parent = await ctx.db.get(args.parentId);
    if (!parent || parent.status !== "running") return { ok: false, reason: "parent_not_running" };
    const may = await check(ctx, parent);
    if (!may.run) return { ok: false, reason: may.reason };
    const contract = findContract(REGISTRY, args.skillSlug, args.version);
    const payload = contract.ok ? exampleInput(contract.found, parent.clientId) : null;
    if (!contract.ok || payload === null || inputProblem(contract.found, payload)) return { ok: false, reason: "no_example" };
    return enqueue(ctx, { workspaceId: parent.workspaceId, userId: parent.requestedBy, fixtureId: parent.fixtureId, roleId: args.roleId, skillSlug: args.skillSlug, version: args.version, payload }, { origin: "delegated", clientId: parent.clientId, parentId: parent._id }, false);
  },
});

const DUE_BATCH = 25;

/** Starts what is due in one synthetic workspace. No clock calls this: it is run by hand, or by a test. */
export const runDue = internalMutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const out: { triggerId: Id<"engineeringOsTriggers">; started: boolean; reason?: string }[] = [];
    if (!backendEnvironment().ok) return out;
    const now = Date.now();
    const rows = await ctx.db.query("engineeringOsTriggers").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect();
    for (const row of rows.filter((item) => item.state === "active" && item.nextAt <= now).slice(0, DUE_BATCH)) {
      const contract = findContract(REGISTRY, row.skillSlug, row.version);
      const payload = contract.ok ? exampleInput(contract.found, row.clientId) : null;
      const current = await revisionsOf(ctx, row.workspaceId, row.roleId, { slug: row.skillSlug, version: row.version });
      const old = current.agent !== row.lifecycle.agent || current.skill !== row.lifecycle.skill;
      const started = old
        ? { ok: false as const, reason: "work_out_of_date" }
        : await enqueue(ctx, { workspaceId: row.workspaceId, userId: row.enabledBy, fixtureId: row.fixtureId, roleId: row.roleId, skillSlug: row.skillSlug, version: row.version, payload }, { origin: "schedule", clientId: row.clientId, triggerId: row._id }, false);
      // A refusal pauses it, with the reason. It never tries again by itself.
      if (started.ok) await ctx.db.patch(row._id, { nextAt: now + row.everyDays * 86_400_000, changedAt: now });
      else await ctx.db.patch(row._id, { state: "paused", pausedReason: started.reason, changedAt: now });
      out.push({ triggerId: row._id, started: started.ok, ...(started.ok ? {} : { reason: started.reason }) });
    }
    return out;
  },
});

/**
 * The rest of the tidying after a change, a batch at a time. If it is interrupted, run it again: the work it has not
 * reached is refused all the same. It does nothing once the subject has been changed again.
 */
export const cleanup = internalMutation({
  args: { workspaceId: v.id("workspaces"), kind: lifecycleKind, key: v.string(), revision: v.number(), /** Marked by the batches before this one. */ marked: v.number() },
  handler: async (ctx, args) => {
    const row = await lifecycleRow(ctx, args.workspaceId, args.kind, args.key);
    const subject = subjectOf(args.kind, args.key);
    if (!row || !subject || row.revision !== args.revision) return { blocked: 0, more: false };
    const { blocked, more } = await tidy(ctx, args.workspaceId, subject, row.state);
    const marked = args.marked + blocked;
    if (more) await ctx.scheduler.runAfter(0, internal.engineeringOsWork.cleanup, { ...args, marked });
    else if (marked) {
      // The real number, once it is known.
      const operationId = `tidy-${row._id}-${row.revision}`;
      await ctx.db.insert("engineeringOsEvents", { workspaceId: args.workspaceId, at: Date.now(), actor: "engineeringOs", action: "workStopped", summary: `${marked} queued ${marked === 1 ? "job was" : "jobs were"} marked as blocked.`, reason: "They were asked for before the change.", ...(args.kind === "agent" ? { roleId: args.key } : { skillKey: args.key }), operationId, requestDigest: operationId, receipt: JSON.stringify({ outcome: "tidied", marked }) });
    }
    return { blocked, more };
  },
});
