/**
 * @vitest-environment edge-runtime
 *
 * The guard on the product's own run path (docs/engineering-os/agent-lifecycle.md). The other paths, the report chat,
 * images, CRM changes and Dealmaker's schedules, are checked in their own tests, where they are set up.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { lifecycleStop, type LifecycleState } from "./lib/agentLifecycle";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const makeTester = () => convexTest(schema, modules);
const network = vi.fn(() => {
  throw new Error("A provider was called.");
});
const NOW = Date.UTC(2026, 11, 23, 15);
const AGENT = "growth-architect";

async function world() {
  const t = makeTester();
  const owner = t.withIdentity({ subject: "dana", email: "dana@example.com", name: "Dana", issuer: "https://clerk.vistrial.test", secondFactor: true });
  const workspaceId = await owner.mutation(api.workspace.create, { name: "Dana and co" });
  await owner.mutation(api.workspace.setAgentState, { workspaceId, slug: AGENT, state: "on" });
  const start = (agentSlug = AGENT) => owner.mutation(api.runs.start, { workspaceId, agentSlug, skillSlug: "test-echo" });
  const set = (state: LifecycleState, revision: number, kind: "agent" | "skill" = "agent", key = AGENT) =>
    t.run(async (ctx) => {
      const row = await ctx.db.query("agentLifecycles").withIndex("by_subject", (q) => q.eq("workspaceId", workspaceId).eq("kind", kind).eq("key", key)).unique();
      const next = { workspaceId, kind, key, state, revision, reviewPending: false, changedBy: "test", changedAt: Date.now() };
      await (row ? ctx.db.patch(row._id, next) : ctx.db.insert("agentLifecycles", next));
    });
  const run = (id: Id<"agentRuns">) => t.run((ctx) => ctx.db.get(id));
  const steps = () => t.run((ctx) => ctx.db.query("runSteps").collect());
  const prepare = (runId: Id<"agentRuns">) => t.mutation(internal.runs.prepare, { runId });
  return { t, owner, workspaceId, start, set, run, steps, prepare };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  network.mockClear();
  vi.stubGlobal("fetch", network);
  vi.stubEnv("ALLOW_DEV_SKILLS", "true");
  // Engineering OS is off throughout: the guard does not depend on it.
  vi.stubEnv("ENGINEERING_OS", undefined);
});
afterEach(() => {
  expect(network).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("an agent nobody has archived", () => {
  it("runs as it always has, carrying revision 0 for both", async () => {
    const w = await world();
    const id = await w.start();
    expect((await w.run(id))?.lifecycle).toEqual({ agent: 0, skill: 0 });
    expect((await w.prepare(id)).done).toBe(false);
  });
});

describe("starting work", () => {
  it.each<LifecycleState>(["archived", "deprecated", "available", "experimental"])("is refused when the agent is %s, under its old name too, and stores nothing", async (state) => {
    const w = await world();
    await w.set(state, 1);
    for (const slug of [AGENT, "sales"]) await expect(w.start(slug)).rejects.toThrow(/This agent is/);
    expect(await w.t.run((ctx) => ctx.db.query("agentRuns").collect())).toEqual([]);
    // Its old switch cannot bring it back, but can still turn it off.
    await expect(w.owner.mutation(api.workspace.setAgentState, { workspaceId: w.workspaceId, slug: AGENT, state: "on" })).rejects.toThrow(/This agent is/);
    await w.owner.mutation(api.workspace.setAgentState, { workspaceId: w.workspaceId, slug: AGENT, state: "off" });
  });

  it("is refused for one archived skill version and no other", async () => {
    const w = await world();
    await w.set("archived", 1, "skill", "test-echo@2");
    await w.start();
    await w.set("archived", 1, "skill", "test-echo@1");
    await expect(w.start()).rejects.toThrow(/This skill is archived/);
  });

  it("is refused in one organization and not in another", async () => {
    const w = await world();
    const sol = w.t.withIdentity({ subject: "sol", email: "sol@example.com", name: "Sol", issuer: "https://clerk.vistrial.test", secondFactor: true });
    const other = await sol.mutation(api.workspace.create, { name: "Second" });
    await sol.mutation(api.workspace.setAgentState, { workspaceId: other, slug: AGENT, state: "on" });
    await w.set("archived", 1);
    await expect(w.start()).rejects.toThrow(/archived/);
    await sol.mutation(api.runs.start, { workspaceId: other, agentSlug: AGENT, skillSlug: "test-echo" });
  });
});

describe("work already under way", () => {
  it("queued: the next step is refused with the reason, and nothing is made", async () => {
    const w = await world();
    const id = await w.start();
    await w.set("archived", 1);
    expect(await w.prepare(id)).toEqual({ done: true });
    expect(await w.run(id)).toMatchObject({ status: "failed" });
    expect((await w.steps()).map((row) => row.resultCode)).toEqual(["agent_archived"]);
  });

  it("archived between being told to use a tool and using it: the tool does nothing", async () => {
    const w = await world();
    const id = await w.start();
    const plan = await w.prepare(id);
    if (plan.done || plan.kind !== "tool") throw new Error("expected a tool");
    await w.set("archived", 1);
    expect(await w.t.mutation(internal.runs.commitTool, { runId: id, idempotencyKey: plan.idempotencyKey, index: plan.index, toolSlug: plan.toolSlug })).toEqual({ status: "failed" });
    expect((await w.steps()).map((row) => [row.toolSlug, row.status, row.resultCode])).toEqual([[plan.toolSlug, "failed", "agent_archived"]]);
    expect(await w.t.run((ctx) => ctx.db.query("runArtifacts").collect())).toEqual([]);
  });

  it("archived while a model was answering: the answer and its cost are kept, and nothing follows", async () => {
    const w = await world();
    const id = await w.start();
    await w.prepare(id);
    await w.set("archived", 1);
    await w.t.mutation(internal.runs.commitModel, { runId: id, idempotencyKey: `${id}:0`, index: 0, text: "A late answer", inputTokens: 1, outputTokens: 1, costCents: 1, provider: "anthropic", model: "x" });
    expect(await w.t.run((ctx) => ctx.db.query("runArtifacts").collect())).toMatchObject([{ body: "A late answer" }]);
    expect(await w.prepare(id)).toEqual({ done: true });
    expect(await w.run(id)).toMatchObject({ status: "failed", costCents: 1 });
    // The clock's own late callbacks change nothing either.
    await w.t.mutation(internal.runs.expire, { runId: id });
    expect((await w.run(id))?.status).toBe("failed");
  });

  it("waiting for an answer: answering does not start it again", async () => {
    const w = await world();
    const id = await w.start();
    await w.t.run((ctx) => ctx.db.patch(id, { status: "waiting", waitingFor: { questionId: "q", questionKey: "offer", question: "What do you sell?", askedAt: NOW } }));
    await w.set("archived", 1);
    await w.owner.mutation(api.runs.answer, { workspaceId: w.workspaceId, runId: id, questionId: "q", answer: "Cleaning" });
    expect(await w.prepare(id)).toEqual({ done: true });
    expect((await w.steps()).map((row) => row.resultCode)).toEqual(["agent_archived"]);
  });

  it("archived, restored and active again: old work stays stopped, with or without a revision, and new work runs", async () => {
    const w = await world();
    const [carrying, older] = [await w.start(), await w.start()];
    // From before revisions were kept.
    await w.t.run((ctx) => ctx.db.patch(older, { lifecycle: undefined }));
    await w.set("archived", 1);
    await w.set("available", 2);
    await w.set("active", 3);
    for (const id of [carrying, older]) expect(await w.prepare(id)).toEqual({ done: true });
    expect((await w.steps()).map((row) => row.resultCode)).toEqual(["work_out_of_date", "work_out_of_date"]);
    const fresh = await w.start();
    expect((await w.run(fresh))?.lifecycle).toEqual({ agent: 3, skill: 0 });
    expect((await w.prepare(fresh)).done).toBe(false);
  });

  it("history stays readable", async () => {
    const w = await world();
    const id = await w.start();
    await w.t.run((ctx) => ctx.db.patch(id, { status: "completed" }));
    await w.set("archived", 1);
    expect(await w.owner.query(api.runs.get, { workspaceId: w.workspaceId, runId: id })).toMatchObject({ status: "completed", skillSlug: "test-echo" });
    expect(await w.owner.query(api.runs.list, { workspaceId: w.workspaceId, agentSlug: AGENT })).toHaveLength(1);
  });
});

describe("in doubt", () => {
  it("work with only a time is old if it was asked for in the same moment as the change", async () => {
    const w = await world();
    await w.set("active", 1);
    const { changedAt } = (await w.t.run((ctx) => ctx.db.query("agentLifecycles").first()))!;
    const ask = (at: number) => w.t.run((ctx) => lifecycleStop(ctx, { workspaceId: w.workspaceId, agentSlug: AGENT, asked: { at } }));
    expect([await ask(changedAt - 1), await ask(changedAt), await ask(changedAt + 1)]).toEqual([{ code: "work_out_of_date" }, { code: "work_out_of_date" }, null]);
  });

  it("two rows for one agent stop everything rather than choose", async () => {
    const w = await world();
    await w.t.run(async (ctx) => {
      for (const state of ["active", "archived"] as const) await ctx.db.insert("agentLifecycles", { workspaceId: w.workspaceId, kind: "agent", key: AGENT, state, revision: 1, reviewPending: false, changedBy: "x", changedAt: 1 });
    });
    await expect(w.start()).rejects.toThrow();
  });
});
