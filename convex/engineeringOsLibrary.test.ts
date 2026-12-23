/**
 * @vitest-environment edge-runtime
 *
 * The Agents and Skills library: states, archive, restore, sharing and transfer (docs/engineering-os/agent-lifecycle.md).
 * Synthetic records only. Any request to the network fails the test. A race is tested by running the two transactions
 * in each order: Convex runs them one after the other, whatever happens around them.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { LifecycleKind, LifecycleState } from "./lib/agentLifecycle";
import { ADVISOR_CONTRACTS } from "./lib/engineeringOs/advisorContracts";
import { CHANNEL_SKILL, type PlanOutput } from "./lib/engineeringOs/channelPlan";
import { EXAMPLE_SKILL } from "./lib/engineeringOs/contracts";
import { isSimulated } from "./lib/engineeringOs/director/shapes";
import { NEXT, TIDY_BATCH } from "./lib/engineeringOs/lifecycle";
import { registryProblems, REGISTRY } from "./lib/engineeringOs/registry";
import { CAREFUL_PLANNER, CLICK_COUNTER } from "./lib/engineeringOs/testDoubles";
import { NOT_FOUND } from "./lib/errors";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const makeTester = () => convexTest(schema, modules);

/** Lets one test break the save after it has written everything. */
const save = vi.hoisted(() => ({ breaks: false, reached: 0 }));
vi.mock("./lib/engineeringOs/transfers", async (original) => {
  const real = await original<typeof import("./lib/engineeringOs/transfers")>();
  return {
    ...real,
    applyTransfer: async (...args: Parameters<typeof real.applyTransfer>) => {
      await real.applyTransfer(...args);
      if (!save.breaks) return;
      save.reached += 1;
      throw new Error("The disk is full.");
    },
  };
});

const LOCAL = "http://127.0.0.1:3210";
const NOW = Date.UTC(2026, 11, 23, 15);
const DAY = 86_400_000;
const STRATEGIST = "growth-architect";
const PLAN_KEY = `${CHANNEL_SKILL}@1`;
const network = vi.fn(() => {
  throw new Error("A provider was called.");
});
const person = (subject: string) => ({ subject, email: `${subject}@example.com`, name: subject, issuer: "https://clerk.vistrial.test", tokenIdentifier: `https://clerk.vistrial.test|${subject}`, secondFactor: true });

async function message(work: Promise<unknown>) {
  try {
    await work;
  } catch (error) {
    const data = (error as { data?: { message?: unknown } }).data;
    return typeof data?.message === "string" ? data.message : String(error);
  }
  throw new Error("expected a refusal");
}

/** Dana operates, Rio is on support, Sol works elsewhere. */
async function world() {
  const t = makeTester();
  const own: Record<string, Id<"workspaces">> = {};
  for (const name of ["dana", "rio", "sol"]) own[name] = await t.withIdentity(person(name)).mutation(api.workspace.create, { name: `${name} and co` });
  const seeded = await t.mutation(internal.engineeringOsFixtures.seed, { target: LOCAL, operator: "dana", reader: "rio" });
  const [workspaceId, harborline] = seeded.fixtures.map((row) => row.workspaceId);
  const grantId = await t.run(async (ctx) => {
    await ctx.db.insert("staff", { userId: "dana", role: "platform_admin" });
    await ctx.db.insert("staff", { userId: "rio", role: "service_team" });
    const grant = { workspaceId, reason: "Library test", startsAt: NOW, expiresAt: NOW + 30 * DAY };
    await ctx.db.insert("staffAccessGrants", { ...grant, staffUserId: "rio" });
    return ctx.db.insert("staffAccessGrants", { ...grant, staffUserId: "dana" });
  });
  const dana = t.withIdentity(person("dana"));
  let count = 0;
  const op = () => `operation-${(count += 1)}`;

  const preview = (key: string, to: LifecycleState, kind: LifecycleKind = "agent") => dana.query(api.engineeringOsLibrary.preview, { workspaceId, kind, key, to });
  /** Looks, then decides on exactly what was seen. */
  const move = async (key: string, to: LifecycleState, kind: LifecycleKind = "agent", operationId = op()) => {
    const seen = await preview(key, to, kind);
    return dana.mutation(api.engineeringOsLibrary.changeState, { workspaceId, operationId, kind, key, to, reason: "For the test", ...(to === "deprecated" ? { guidance: "Use another." } : {}), expectedRevision: seen.revision, previewDigest: seen.digest, confirmed: true });
  };
  const review = async (key: string, kind: LifecycleKind = "agent") => {
    const revision = (await rows("agentLifecycles")).find((row) => row.kind === kind && row.key === key)!.revision;
    return dana.mutation(api.engineeringOsLibrary.review, { workspaceId, operationId: op(), kind, key, note: "Looked at it", expectedRevision: revision });
  };
  const rows = <T extends "agentLifecycles" | "engineeringOsWork" | "engineeringOsTriggers" | "engineeringOsTransfers" | "engineeringOsOwners" | "engineeringOsEvents" | "engineeringOsGrants">(table: T) => t.run(async (ctx) => (await ctx.db.query(table).collect()).filter((row) => !("engagementId" in row)));
  const enqueue = async (roleId = STRATEGIST, skillSlug = CHANNEL_SKILL, file = true) => dana.mutation(api.engineeringOsLibrary.runExample, { workspaceId, roleId, skillSlug, version: 1, file });
  const queued = async (roleId?: string, skillSlug?: string, file?: boolean) => {
    const made = await enqueue(roleId, skillSlug, file);
    if (!made.ok) throw new Error(made.reason);
    return made.workId;
  };
  const work = async (id: Id<"engineeringOsWork">) => (await t.run((ctx) => ctx.db.get(id)))!;
  const settle = () => t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));

  const start = (targetRoleId: string, intent: "share" | "transfer", more: { skillSlug?: string; sourceRoleId?: string } = {}) =>
    dana.mutation(api.engineeringOsLibrary.start, { workspaceId, operationId: op(), sourceRoleId: STRATEGIST, targetRoleId, skillSlug: CHANNEL_SKILL, version: 1, intent, reason: "To try it", ...more });
  const compare = (transferId: Id<"engineeringOsTransfers">) => dana.mutation(api.engineeringOsLibrary.compare, { workspaceId, operationId: op(), transferId });
  const approve = async (transferId: Id<"engineeringOsTransfers">, operationId = op()) => {
    const seen = await dana.query(api.engineeringOsLibrary.transfer, { workspaceId, transferId });
    return dana.mutation(api.engineeringOsLibrary.approve, { workspaceId, operationId, transferId, evidenceDigest: seen.evidence!.digest, note: "It matches", confirmed: true });
  };
  /** A finished share or transfer to the careful planner. */
  const done = async (intent: "share" | "transfer", target = CAREFUL_PLANNER) => {
    const made = await start(target, intent);
    if (made.outcome !== "started") throw new Error(JSON.stringify(made));
    expect(await compare(made.transferId)).toMatchObject({ outcome: "passed" });
    expect(await approve(made.transferId)).toMatchObject({ outcome: "committed" });
    return made.transferId;
  };
  const reverse = async (transferId: Id<"engineeringOsTransfers">, expected?: number) => {
    const revision = expected ?? (await rows("engineeringOsOwners"))[0].revision;
    return dana.mutation(api.engineeringOsLibrary.reverse, { workspaceId, operationId: op(), transferId, expectedOwnerRevision: revision, reason: "Back again" });
  };
  const owner = async () => (await dana.query(api.engineeringOsLibrary.skill, { workspaceId, key: PLAN_KEY })).owner.id;
  const uses = async () => (await rows("engineeringOsGrants")).filter((row) => row.workspaceId === workspaceId && !isSimulated(row.skillSlug)).map((row) => `${row.roleId}:${row.state}`).sort();
  return { t, own, workspaceId, harborline, grantId, dana, rio: t.withIdentity(person("rio")), sol: t.withIdentity(person("sol")), op, preview, move, review, rows, enqueue, queued, work, settle, start, compare, approve, done, reverse, owner, uses };
}
type World = Awaited<ReturnType<typeof world>>;

/** The first batch of tidying after a change, without running anything else that is waiting. */
const tidyUp = (w: World, key = STRATEGIST, kind: LifecycleKind = "agent", revision = 1, marked = 0) => w.t.mutation(internal.engineeringOsWork.cleanup, { workspaceId: w.workspaceId, kind, key, revision, marked });
const claim = (w: World, workId: Id<"engineeringOsWork">) => w.t.mutation(internal.engineeringOsWork.claim, { workId });
const finish = (w: World, workId: Id<"engineeringOsWork">, output = "{}", attempt = 1) => w.t.mutation(internal.engineeringOsWork.finish, { workId, attempt, output });
const submit = (w: World, workId: Id<"engineeringOsWork">) => w.t.mutation(internal.engineeringOsWork.submit, { workId });
const WITH_PLANNER = ["director:enabled", `${CAREFUL_PLANNER}:enabled`, `${STRATEGIST}:enabled`, "inspector:enabled"];
const SEEDED_USES = ["director:enabled", `${STRATEGIST}:enabled`, "inspector:enabled"];

beforeEach(() => {
  save.breaks = false;
  save.reached = 0;
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  network.mockClear();
  vi.stubGlobal("fetch", network);
  vi.stubEnv("CONVEX_CLOUD_URL", LOCAL);
  vi.stubEnv("ENGINEERING_OS", "development");
  vi.stubEnv("ENGINEERING_OS_DEPLOYMENT", LOCAL);
});
afterEach(() => {
  expect(network).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const STATES: LifecycleState[] = ["available", "experimental", "active", "archived", "deprecated"];

describe("states", () => {
  it.each(STATES.flatMap((from) => STATES.filter((to) => to !== from).map((to) => [from, to] as const)))("%s to %s is allowed only if the table says so", async (from, to) => {
    const w = await world();
    await w.t.run((ctx) => ctx.db.insert("agentLifecycles", { workspaceId: w.workspaceId, kind: "agent", key: STRATEGIST, state: from, revision: 4, reviewPending: false, changedBy: "x", changedAt: 1 }));
    const result = await w.move(STRATEGIST, to);
    const row = (await w.rows("agentLifecycles"))[0];
    if (NEXT[from].includes(to)) {
      expect(result).toMatchObject({ outcome: "changed", from, to, revision: 5 });
      expect(row).toMatchObject({ state: to, revision: 5, reviewPending: to === "available" && (from === "archived" || from === "deprecated") });
    } else {
      expect(result).toMatchObject({ outcome: "blocked", blockers: [`Something ${from} cannot become ${to}.`] });
      expect(row).toMatchObject({ state: from, revision: 4 });
      expect(await w.rows("engineeringOsEvents")).toEqual([]);
    }
  });

  it("start from what the product already keeps, storing nothing", async () => {
    const w = await world();
    const seen = await w.dana.query(api.engineeringOsLibrary.library, { workspaceId: w.workspaceId });
    const state = Object.fromEntries(seen.agents.map((row) => [row.name, row.state]));
    expect(state).toMatchObject({ Strategist: "experimental", Inspector: "experimental", Dealmaker: "available", Advisor: "available", Marketer: "available" });
    expect(Object.fromEntries(seen.skills.map((row) => [row.slug, row.state]))).toMatchObject({ "offer-intelligence": "active", "solve-break-even": "available", [CHANNEL_SKILL]: "experimental" });
    expect(await w.rows("agentLifecycles")).toEqual([]);
  });

  it("only what is built can be made active: not a planned role, not Advisor, not a reserved skill", async () => {
    const w = await world();
    for (const key of ["advisor", "campaign-execution", "engineer"]) for (const to of ["active", "experimental"] as const) expect(await w.move(key, to), key).toMatchObject({ outcome: "blocked", blockers: expect.arrayContaining([expect.stringMatching(/is planned/)]) });
    for (const row of ADVISOR_CONTRACTS) expect(await w.move(`${row.slug}@1`, "active", "skill")).toMatchObject({ outcome: "blocked", blockers: ["This skill is not built."] });
    // Dealmaker is built, but is allowed nothing here.
    expect(await w.move("sales-conversion", "active")).toMatchObject({ outcome: "blocked", blockers: ["It is not allowed any skill here."] });
    expect(await w.rows("agentLifecycles")).toEqual([]);
  });

  it("retiring needs to say what to use instead", async () => {
    const w = await world();
    const seen = await w.preview(STRATEGIST, "deprecated");
    const ask = { workspaceId: w.workspaceId, kind: "agent" as const, key: STRATEGIST, to: "deprecated" as const, reason: "Old", expectedRevision: 0, previewDigest: seen.digest, confirmed: true };
    expect(await w.dana.mutation(api.engineeringOsLibrary.changeState, { ...ask, operationId: w.op() })).toMatchObject({ outcome: "blocked" });
    expect(await w.dana.mutation(api.engineeringOsLibrary.changeState, { ...ask, operationId: w.op(), guidance: "Use the careful planner." })).toMatchObject({ outcome: "changed" });
    expect((await w.dana.query(api.engineeringOsLibrary.agent, { workspaceId: w.workspaceId, roleId: STRATEGIST })).guidance).toBe("Use the careful planner.");
  });
});

describe("a decision", () => {
  it("happens once: the same request again gives the same receipt, and other contents under its id are refused", async () => {
    const w = await world();
    const seen = await w.preview(STRATEGIST, "archived");
    const ask = { workspaceId: w.workspaceId, operationId: "archive-once", kind: "agent" as const, key: STRATEGIST, to: "archived" as const, reason: "Not needed", expectedRevision: seen.revision, previewDigest: seen.digest, confirmed: true };
    const first = await w.dana.mutation(api.engineeringOsLibrary.changeState, ask);
    expect(first).toMatchObject({ outcome: "changed", revision: 1, paused: 1, eventId: expect.any(String) });
    expect(await w.dana.mutation(api.engineeringOsLibrary.changeState, ask)).toEqual(first);
    expect(await message(w.dana.mutation(api.engineeringOsLibrary.changeState, { ...ask, reason: "Another reason" }))).toMatch(/already used for something else/);
    expect(await w.rows("engineeringOsEvents")).toHaveLength(1);
    expect((await w.rows("agentLifecycles"))[0].revision).toBe(1);
  });

  it("made on an old preview changes nothing: a schedule or its state changed since", async () => {
    const w = await world();
    const seen = await w.preview(STRATEGIST, "archived");
    const decide = () => w.dana.mutation(api.engineeringOsLibrary.changeState, { workspaceId: w.workspaceId, operationId: w.op(), kind: "agent", key: STRATEGIST, to: "archived", reason: "Old news", expectedRevision: seen.revision, previewDigest: seen.digest, confirmed: true });
    const [mine] = (await w.rows("engineeringOsTriggers")).filter((row) => row.workspaceId === w.workspaceId && row.roleId === STRATEGIST);
    await w.t.run((ctx) => ctx.db.patch(mine._id, { state: "paused" }));
    expect(await decide()).toEqual({ outcome: "stale", eventId: null });
    await w.t.run((ctx) => ctx.db.patch(mine._id, { state: "active" }));
    // The same picture again, so the decision stands.
    expect(await decide()).toMatchObject({ outcome: "changed" });
    expect(await decide()).toEqual({ outcome: "stale", eventId: null });
  });

  it("a busy agent can still be stopped: jobs coming and going after the preview are no reason to refuse", async () => {
    const w = await world();
    const [first] = [await w.queued(), await w.queued(), await w.queued()];
    const seen = await w.preview(STRATEGIST, "archived");
    await claim(w, first);
    await finish(w, first);
    expect(seen.work).toMatchObject({ queued: 3, running: 0 });
    expect(await w.dana.mutation(api.engineeringOsLibrary.changeState, { workspaceId: w.workspaceId, operationId: w.op(), kind: "agent", key: STRATEGIST, to: "archived", reason: "Stop now", expectedRevision: 0, previewDigest: seen.digest, confirmed: true })).toMatchObject({ outcome: "changed" });
    await w.settle();
    const { events } = await w.dana.query(api.engineeringOsLibrary.agent, { workspaceId: w.workspaceId, roleId: STRATEGIST });
    expect(events.map((row) => row.summary)).toEqual(["2 queued jobs were marked as blocked.", "Strategist was archived."]);
  });

  it("needs a reason and a confirmation", async () => {
    const w = await world();
    const seen = await w.preview(STRATEGIST, "archived");
    const ask = { workspaceId: w.workspaceId, operationId: "needs-both", kind: "agent" as const, key: STRATEGIST, to: "archived" as const, expectedRevision: 0, previewDigest: seen.digest };
    expect(await message(w.dana.mutation(api.engineeringOsLibrary.changeState, { ...ask, reason: " ", confirmed: true }))).toMatch(/Say why/);
    expect(await message(w.dana.mutation(api.engineeringOsLibrary.changeState, { ...ask, reason: "Because", confirmed: false }))).toMatch(/Confirm/);
    expect(await w.rows("agentLifecycles")).toEqual([]);
  });
});

describe("archive against work under way, in both orders", () => {
  it("putting work in the queue", async () => {
    const after = await world();
    await after.move(STRATEGIST, "archived");
    expect(await after.enqueue()).toEqual({ ok: false, reason: "agent_archived" });
    const before = await world();
    const workId = await before.queued();
    expect(await before.move(STRATEGIST, "archived")).toMatchObject({ outcome: "changed" });
    expect(await tidyUp(before)).toEqual({ blocked: 1, more: false });
    expect(await before.work(workId)).toMatchObject({ status: "blocked", reason: "agent_archived", filing: { state: "cancelled" } });
    await before.settle();
    expect((await before.work(workId)).output).toBeUndefined();
  });

  it("taking it from the queue, even if the tidying never happened", async () => {
    const w = await world();
    const workId = await w.queued();
    await w.move(STRATEGIST, "archived");
    expect((await w.work(workId)).status).toBe("queued");
    expect(await claim(w, workId)).toBeNull();
    expect(await w.work(workId)).toMatchObject({ status: "blocked", reason: "agent_archived" });
  });

  it("while it is being worked out: the result becomes history and is not filed", async () => {
    const w = await world();
    const workId = await w.queued();
    expect(await claim(w, workId)).not.toBeNull();
    expect(await w.move(STRATEGIST, "archived")).toMatchObject({ outcome: "changed" });
    expect(await tidyUp(w)).toEqual({ blocked: 0, more: false });
    expect(await finish(w, workId)).toEqual({ file: false });
    expect(await submit(w, workId)).toBeNull();
    expect(await w.work(workId)).toMatchObject({ status: "done", output: "{}", keptAsHistory: true, filing: { state: "cancelled" } });
  });

  it("just before it is filed: it is not", async () => {
    const w = await world();
    const workId = await w.queued();
    await claim(w, workId);
    expect(await finish(w, workId)).toEqual({ file: true });
    await w.move(STRATEGIST, "archived");
    expect(await submit(w, workId)).toBeNull();
    expect(await w.work(workId)).toMatchObject({ keptAsHistory: true, filing: { state: "cancelled" } });
  });

  it("just after it was handed over: it says it does not know, never cancelled, until the answer comes", async () => {
    const w = await world();
    const workId = await w.queued();
    await claim(w, workId);
    await finish(w, workId);
    expect(await submit(w, workId)).toEqual({ key: workId });
    await w.move(STRATEGIST, "archived");
    await tidyUp(w);
    expect(await w.work(workId)).toMatchObject({ status: "done", filing: { state: "unknown" } });
    // Not tried again, and not handed over again.
    expect(await submit(w, workId)).toBeNull();
    expect(await w.t.mutation(internal.engineeringOsWork.retry, { workId })).toEqual({ retried: false, reason: "not_failed" });
    const jobs = await w.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(await w.t.mutation(internal.engineeringOsWork.receipt, { workId, receipt: "late" })).toEqual({ recorded: true });
    expect(await w.work(workId)).toMatchObject({ filing: { state: "confirmed", receipt: "late" } });
    // The late answer started nothing, and a second one is ignored.
    expect(await w.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).toHaveLength(jobs.length);
    expect(await w.t.mutation(internal.engineeringOsWork.receipt, { workId, receipt: "again" })).toEqual({ recorded: false });
    expect((await w.rows("agentLifecycles"))[0].state).toBe("archived");
  });

  it("trying again after a failure", async () => {
    const w = await world();
    const [first, second] = [await w.queued(), await w.queued()];
    for (const workId of [first, second]) {
      await claim(w, workId);
      await w.t.mutation(internal.engineeringOsWork.finish, { workId, attempt: 1 });
      expect((await w.work(workId)).status).toBe("failed");
    }
    expect(await w.t.mutation(internal.engineeringOsWork.retry, { workId: first })).toEqual({ retried: true });
    // The first try's late result does not count for the second.
    expect(await finish(w, first, "{}", 1)).toEqual({ file: false });
    await w.move(STRATEGIST, "archived");
    expect(await w.t.mutation(internal.engineeringOsWork.retry, { workId: second })).toEqual({ retried: false, reason: "agent_archived" });
    await w.settle();
    expect([(await w.work(first)).status, (await w.work(second)).status]).toEqual(["blocked", "blocked"]);
  });

  it("handing work to another agent: refused if either is archived", async () => {
    const delegate = (w: World, parentId: Id<"engineeringOsWork">, roleId: string, skillSlug: string) => w.t.mutation(internal.engineeringOsWork.delegate, { parentId, roleId, skillSlug, version: 1 });
    for (const [archived, reason] of [[null, null], ["director", "agent_archived"], ["inspector", "agent_archived"]] as const) {
      const w = await world();
      const parent = await w.queued("director", EXAMPLE_SKILL);
      await claim(w, parent);
      if (archived) await w.move(archived, "archived");
      const made = await delegate(w, parent, "inspector", EXAMPLE_SKILL);
      expect(made, String(archived)).toMatchObject(reason ? { ok: false, reason } : { ok: true });
      // Nobody can hand on what they were never allowed.
      if (!archived) expect(await delegate(w, parent, "advisor", CHANNEL_SKILL)).toEqual({ ok: false, reason: "not_bound" });
    }
  });

  it("a schedule: paused at once, never started, and another agent's goes on", async () => {
    const w = await world();
    await w.move(STRATEGIST, "archived");
    expect((await w.rows("engineeringOsTriggers")).filter((row) => row.workspaceId === w.workspaceId).map((row) => [row.name, row.state, row.pausedReason])).toEqual([["Monday channel plan", "paused", "agent_archived"], ["Friday report count", "active", undefined]]);
    vi.setSystemTime(NOW + 8 * DAY);
    // As if pausing had failed: it still does not start.
    const mine = (await w.rows("engineeringOsTriggers")).find((row) => row.workspaceId === w.workspaceId && row.roleId === STRATEGIST)!;
    await w.t.run((ctx) => ctx.db.patch(mine._id, { state: "active" }));
    const ran = await w.t.mutation(internal.engineeringOsWork.runDue, { workspaceId: w.workspaceId });
    expect(ran.map((row) => [row.started, row.reason])).toEqual([[false, "work_out_of_date"], [true, undefined]]);
    await w.settle();
    expect((await w.rows("engineeringOsWork")).filter((row) => row.origin === "schedule").map((row) => [row.roleId, row.status])).toEqual([["inspector", "done"]]);
  });

  it("many jobs: the rest are tidied in batches, an interruption changes nothing, and it can be taken up again", async () => {
    const w = await world();
    for (let i = 0; i < TIDY_BATCH * 2 + 3; i += 1) await w.queued();
    await w.queued("inspector", EXAMPLE_SKILL);
    await w.move(STRATEGIST, "archived");
    expect(await tidyUp(w)).toEqual({ blocked: TIDY_BATCH, more: true });
    const left = async () => (await w.rows("engineeringOsWork")).filter((row) => row.roleId === STRATEGIST && row.status === "queued");
    expect(await left()).toHaveLength(TIDY_BATCH + 3);
    // Interrupted here. What is left still cannot run.
    expect(await claim(w, (await left())[0]._id)).toBeNull();
    expect(await tidyUp(w)).toEqual({ blocked: TIDY_BATCH, more: true });
    // An older tidy-up has no say once the agent has moved on.
    expect(await tidyUp(w, STRATEGIST, "agent", 0)).toEqual({ blocked: 0, more: false });
    await w.settle();
    expect(await left()).toEqual([]);
    expect((await w.rows("engineeringOsWork")).filter((row) => row.origin === "person" && row.status === "done").map((row) => row.roleId)).toEqual(["inspector"]);
  });

  it("holds with Engineering OS switched off, and nothing else starts either", async () => {
    const w = await world();
    const workId = await w.queued();
    vi.stubEnv("ENGINEERING_OS", undefined);
    expect(await claim(w, workId)).toBeNull();
    expect(await w.work(workId)).toMatchObject({ status: "blocked", reason: "flag_off" });
    expect(await w.t.mutation(internal.engineeringOsWork.runDue, { workspaceId: w.workspaceId })).toEqual([]);
    expect(await message(w.dana.query(api.engineeringOsLibrary.library, { workspaceId: w.workspaceId }))).toBe(NOT_FOUND);
  });
});

describe("restore", () => {
  it("comes back to be reviewed, then can be made active; only new work runs, and schedules stay paused", async () => {
    const w = await world();
    const old = await w.queued();
    await w.move(STRATEGIST, "archived");
    expect(await w.move(STRATEGIST, "available")).toMatchObject({ outcome: "changed", from: "archived", revision: 2 });
    // Not active, not reviewed: neither a run nor an activation.
    expect(await w.enqueue()).toEqual({ ok: false, reason: "agent_not_active" });
    expect(await w.move(STRATEGIST, "active")).toMatchObject({ outcome: "blocked", blockers: ["It was restored and has not been reviewed yet."] });
    // A second trip to the archive is no way round the review.
    await w.move(STRATEGIST, "deprecated");
    await w.move(STRATEGIST, "archived");
    await w.move(STRATEGIST, "available");
    expect(await w.review(STRATEGIST)).toMatchObject({ outcome: "reviewed" });
    expect(await w.enqueue()).toEqual({ ok: false, reason: "agent_not_active" });
    expect(await w.move(STRATEGIST, "active")).toMatchObject({ outcome: "changed", to: "active" });

    // The old job, even put back in the queue by hand, is still refused.
    await w.t.run((ctx) => ctx.db.patch(old, { status: "queued", reason: undefined, filing: { state: "unsent" } }));
    expect(await claim(w, old)).toBeNull();
    expect((await w.work(old)).reason).toBe("work_out_of_date");
    const fresh = await w.queued();
    await w.settle();
    expect(await w.work(fresh)).toMatchObject({ status: "done", filing: { state: "confirmed" } });
    expect((await w.rows("engineeringOsTriggers")).find((row) => row.workspaceId === w.workspaceId && row.roleId === STRATEGIST)?.state).toBe("paused");
    expect((await w.dana.query(api.engineeringOsLibrary.agent, { workspaceId: w.workspaceId, roleId: STRATEGIST })).events.map((row) => row.action)).toEqual(["activated", "reviewed", "restored", "archived", "deprecated", "restored", "archived"]);
  });

  it("an approval from before never returns: work carries the revision it was approved under", async () => {
    const w = await world();
    const workId = await w.queued();
    await claim(w, workId);
    await finish(w, workId);
    await w.move(STRATEGIST, "archived");
    await w.move(STRATEGIST, "available");
    await w.review(STRATEGIST);
    await w.move(STRATEGIST, "active");
    expect(await submit(w, workId)).toBeNull();
    expect((await w.work(workId)).filing.state).toBe("cancelled");
  });
});

describe("one version of a skill", () => {
  it("cannot be archived while another agent uses it; once that ends, it stops for everyone and says so", async () => {
    const w = await world();
    const key = `${EXAMPLE_SKILL}@1`;
    expect(await w.move(key, "archived", "skill")).toMatchObject({ outcome: "blocked", blockers: ["Director still uses this version. End that first."] });
    expect(await w.dana.mutation(api.engineeringOsLibrary.endUse, { workspaceId: w.workspaceId, operationId: w.op(), roleId: "director", skillSlug: EXAMPLE_SKILL, version: 1, reason: "No longer needed" })).toMatchObject({ outcome: "revoked" });
    expect(await w.enqueue("director", EXAMPLE_SKILL)).toEqual({ ok: false, reason: "grant_disabled" });
    // Ending Director's use left Inspector's alone.
    const workId = await w.queued("inspector", EXAMPLE_SKILL, false);
    expect(await w.move(key, "archived", "skill")).toMatchObject({ outcome: "changed", paused: 1 });
    await tidyUp(w, key, "skill");
    expect((await w.work(workId)).reason).toBe("skill_archived");
    expect(await w.enqueue("inspector", EXAMPLE_SKILL)).toEqual({ ok: false, reason: "skill_archived" });
    // The agent itself, and other skills, are not archived.
    expect((await w.dana.query(api.engineeringOsLibrary.library, { workspaceId: w.workspaceId })).agents.find((row) => row.id === "inspector")?.state).toBe("experimental");
    await w.queued();
  });
});

describe("sharing and transferring", () => {
  it("a match on the accounting brief: every plan names its buyer, rule, next step and measure, at $250 each, with no forecast", async () => {
    const w = await world();
    const made = await w.start(CAREFUL_PLANNER, "share");
    if (made.outcome !== "started") throw new Error("not started");
    // A candidate can do nothing.
    expect(await w.uses()).toEqual(SEEDED_USES);
    expect(await w.enqueue(CAREFUL_PLANNER)).toEqual({ ok: false, reason: "not_bound" });
    expect(await w.compare(made.transferId)).toEqual({ outcome: "passed", problems: [], eventId: expect.any(String) });
    expect(await w.enqueue(CAREFUL_PLANNER)).toEqual({ ok: false, reason: "not_bound" });

    const { evidence } = await w.dana.query(api.engineeringOsLibrary.transfer, { workspaceId: w.workspaceId, transferId: made.transferId });
    expect(evidence!.differences.map((row) => row.kind)).toEqual(["wording", "wording"]);
    for (const side of [evidence!.source, evidence!.candidate] as PlanOutput[]) {
      expect(side.plans.map((row) => row.channel)).toEqual(["linkedin", "paidAds"]);
      for (const row of side.plans) {
        expect(row).toMatchObject({ budgetCents: 200_000, goalConversations: 8, ceilingCents: 25_000, forecast: null, measure: { unit: "heldQualifiedConversation" } });
        expect([row.buyer, row.qualification.words, row.nextStep.words].every(Boolean)).toBe(true);
      }
      expect(side.heldQualifiedConversations).toEqual({ count: 0, evidence: [] });
    }
  });

  it("eight clicks counted as eight conversations: the right shape, and refused", async () => {
    const w = await world();
    for (const intent of ["share", "transfer"] as const) {
      const made = await w.start(CLICK_COUNTER, intent);
      if (made.outcome !== "started") throw new Error("not started");
      const result = await w.compare(made.transferId);
      expect(result).toMatchObject({ outcome: "failed", problems: expect.arrayContaining(["Click counter: 8 clicks were counted as held qualified conversations. A click is not a conversation.", "2 results differ from Strategist's in substance."]) });
      expect(JSON.stringify(result)).not.toMatch(/right shape/);
      // Kept as a failure, and it cannot be approved.
      expect(await w.approve(made.transferId)).toMatchObject({ outcome: "stale" });
      expect((await w.rows("engineeringOsTransfers")).at(-1)).toMatchObject({ status: "failed", evidence: expect.any(Object) });
    }
    expect([await w.owner(), await w.uses()]).toEqual([STRATEGIST, SEEDED_USES]);
  });

  it("sharing: the owner stays, both can use it, and archiving the owner leaves the other working", async () => {
    const w = await world();
    await w.done("share");
    expect([await w.owner(), await w.uses()]).toEqual([STRATEGIST, WITH_PLANNER]);
    const before = await w.queued(CAREFUL_PLANNER);
    expect((await w.preview(STRATEGIST, "archived")).consumers).toEqual([{ skill: "Example channel plan", roleId: CAREFUL_PLANNER, name: "Careful planner" }]);
    await w.move(STRATEGIST, "archived");
    expect(await w.enqueue(STRATEGIST)).toEqual({ ok: false, reason: "agent_archived" });
    const after = await w.queued(CAREFUL_PLANNER);
    await w.settle();
    for (const id of [before, after]) expect(await w.work(id)).toMatchObject({ status: "done", roleId: CAREFUL_PLANNER, filing: { state: "confirmed" } });
    // The original's history is still there, under its own name, with the older record's version unknown.
    const { work } = await w.dana.query(api.engineeringOsLibrary.agent, { workspaceId: w.workspaceId, roleId: STRATEGIST });
    expect(work.map((row) => [row.agent, row.version, row.hasOutput])).toEqual([["Strategist", 1, true], ["Strategist", null, true]]);
    expect(await w.dana.query(api.engineeringOsLibrary.output, { workspaceId: w.workspaceId, workId: work[0].id })).toMatchObject({ agent: "Strategist", output: { plans: expect.any(Array) } });
  });

  it("transferring: the owner changes, the original can still use it, history keeps its name, and old work does not move", async () => {
    const w = await world();
    const history = (await w.rows("engineeringOsWork")).filter((row) => row.workspaceId === w.workspaceId);
    const id = await w.done("transfer");
    expect([await w.owner(), await w.uses()]).toEqual([CAREFUL_PLANNER, WITH_PLANNER]);
    expect((await w.rows("engineeringOsWork")).filter((row) => row.workspaceId === w.workspaceId)).toEqual(history);
    await w.queued(STRATEGIST);
    // The shared catalog and the skill's written owner are untouched.
    expect(REGISTRY.contracts.find((row) => row.slug === CHANNEL_SKILL)!.owner).toEqual({ agentSlug: STRATEGIST });
    expect(registryProblems(REGISTRY)).toEqual([]);
    expect((await w.rows("engineeringOsEvents")).map((row) => row.action)).toEqual(["transferStarted", "comparisonPassed", "transferred"]);

    // Given back: ownership returns, and nobody's use changes.
    expect(await w.reverse(id)).toMatchObject({ outcome: "reversed", owner: "Strategist" });
    expect([await w.owner(), await w.uses()]).toEqual([STRATEGIST, WITH_PLANNER]);
    expect((await w.rows("engineeringOsEvents")).map((row) => row.action).slice(-2)).toEqual(["transferred", "transferReversed"]);
    expect(await w.reverse(id)).toMatchObject({ outcome: "blocked" });
  });

  it("a reversal gives nobody a permission back", async () => {
    const w = await world();
    const id = await w.done("transfer");
    await w.dana.mutation(api.engineeringOsLibrary.endUse, { workspaceId: w.workspaceId, operationId: w.op(), roleId: STRATEGIST, skillSlug: CHANNEL_SKILL, version: 1, reason: "Moved on" });
    await w.reverse(id);
    expect(await w.uses()).toContain(`${STRATEGIST}:disabled`);
    expect(await w.enqueue(STRATEGIST)).toEqual({ ok: false, reason: "grant_disabled" });
  });

  it("a reversal that would undo something newer is refused, as is one to an archived agent", async () => {
    const w = await world();
    const id = await w.done("transfer");
    expect(await w.reverse(id, 9)).toMatchObject({ outcome: "stale" });
    const row = (await w.rows("engineeringOsOwners"))[0];
    await w.t.run((ctx) => ctx.db.patch(row._id, { revision: 2 }));
    expect(await w.reverse(id)).toMatchObject({ outcome: "blocked", blockers: ["The owner has changed again since. Reversing this would undo that too."] });
    await w.t.run((ctx) => ctx.db.patch(row._id, { revision: 1 }));
    await w.move(STRATEGIST, "archived");
    expect(await w.reverse(id)).toMatchObject({ outcome: "blocked", blockers: ["Strategist is archived, so it cannot own a skill."] });
    expect(await w.owner()).toBe(CAREFUL_PLANNER);
  });

  it("only one at a time: a second is refused, and cancelling the first makes room", async () => {
    const w = await world();
    const first = await w.start(CAREFUL_PLANNER, "transfer");
    expect(await w.start(CLICK_COUNTER, "transfer")).toMatchObject({ outcome: "blocked", blockers: ["Another share or transfer of this version is under way."] });
    if (first.outcome !== "started") throw new Error("not started");
    // Nor can either side be archived from under it.
    expect(await w.move(STRATEGIST, "archived")).toMatchObject({ outcome: "blocked" });
    expect(await w.dana.mutation(api.engineeringOsLibrary.cancel, { workspaceId: w.workspaceId, operationId: w.op(), transferId: first.transferId, reason: "Changed my mind" })).toMatchObject({ outcome: "cancelled", owner: "Strategist" });
    expect(await w.start(CLICK_COUNTER, "transfer")).toMatchObject({ outcome: "started" });
    expect(await w.uses()).toEqual(SEEDED_USES);
  });

  it("approving twice at once changes the owner once", async () => {
    const w = await world();
    const made = await w.start(CAREFUL_PLANNER, "transfer");
    if (made.outcome !== "started") throw new Error("not started");
    await w.compare(made.transferId);
    const results = await Promise.all([w.approve(made.transferId), w.approve(made.transferId)]);
    expect(results.map((row) => row.outcome).sort()).toEqual(["committed", "stale"]);
    expect(await w.rows("engineeringOsOwners")).toMatchObject([{ revision: 1 }]);
  });

  it.each<[string, (w: World) => Promise<unknown>, RegExp]>([
    ["the owner was changed", (w) => w.t.run(async (ctx) => { await ctx.db.insert("agentLifecycles", { workspaceId: w.workspaceId, kind: "agent", key: STRATEGIST, state: "active", revision: 1, reviewPending: false, changedBy: "x", changedAt: 1 }); }), /agents was changed since/],
    ["the skill was changed", (w) => w.t.run(async (ctx) => { await ctx.db.insert("agentLifecycles", { workspaceId: w.workspaceId, kind: "skill", key: PLAN_KEY, state: "active", revision: 1, reviewPending: false, changedBy: "x", changedAt: 1 }); }), /skill was changed since/],
    ["a day has passed", async () => vi.setSystemTime(NOW + 2 * DAY), /more than a day old/],
    ["the target was archived", (w) => w.t.run(async (ctx) => { await ctx.db.insert("agentLifecycles", { workspaceId: w.workspaceId, kind: "agent", key: CAREFUL_PLANNER, state: "archived", revision: 1, reviewPending: false, changedBy: "x", changedAt: 1 }); }), /changed since|archived/],
  ])("an old comparison does not count: %s", async (_, change, words) => {
    const w = await world();
    const made = await w.start(CAREFUL_PLANNER, "transfer");
    if (made.outcome !== "started") throw new Error("not started");
    await w.compare(made.transferId);
    await change(w);
    const result = await w.approve(made.transferId);
    expect(result).toMatchObject({ outcome: "failed" });
    expect(JSON.stringify(result)).toMatch(words);
    expect(await w.uses()).toEqual(SEEDED_USES);
    expect(await w.rows("engineeringOsOwners")).toEqual([]);
    expect((await w.rows("engineeringOsTransfers"))[0]).toMatchObject({ status: "failed" });
  });

  it("a save that fails halfway is undone whole, and the failure is kept", async () => {
    const w = await world();
    const made = await w.start(CAREFUL_PLANNER, "transfer");
    if (made.outcome !== "started") throw new Error("not started");
    await w.compare(made.transferId);
    // Every write is made, and then the save fails.
    save.breaks = true;
    expect(await w.approve(made.transferId)).toMatchObject({ outcome: "failed", problems: ["The change could not be saved, so all of it was undone."] });
    expect(save.reached).toBe(1);
    expect(await w.rows("engineeringOsOwners")).toEqual([]);
    expect([await w.owner(), await w.uses()]).toEqual([STRATEGIST, SEEDED_USES]);
    expect((await w.rows("engineeringOsTransfers"))[0]).toMatchObject({ status: "failed", evidence: expect.any(Object) });
    expect((await w.rows("engineeringOsTransfers"))[0]).not.toHaveProperty("decision");
    expect((await w.rows("engineeringOsEvents")).at(-1)?.action).toBe("transferFailed");
    // It can be tried again from the start.
    save.breaks = false;
    await w.done("transfer");
  });

  it("refuses what it cannot judge or allow, and says why", async () => {
    const w = await world();
    const why = async (target: string, more = {}) => ((await w.start(target, "share", more)) as { blockers: string[] }).blockers?.join(" ");
    expect(await why("campaign-execution")).toMatch(/Marketer has nothing of its own built/);
    expect(await why(CAREFUL_PLANNER, { skillSlug: "offer-intelligence" })).toMatch(/It needs 3 tools Careful planner is not allowed\. Each needs its own approval/);
    expect(await why(CAREFUL_PLANNER, { skillSlug: "campaign-strategy" })).toMatch(/not built/);
    expect(await why(CAREFUL_PLANNER, { sourceRoleId: "sales-conversion" })).toMatch(/Dealmaker does not own this version/);
    expect(await why(STRATEGIST)).toMatch(/Choose a different agent/);
    expect(await message(w.start("nobody", "share"))).toBe(NOT_FOUND);
    await w.done("share");
    expect(await why(CAREFUL_PLANNER)).toMatch(/can already use it/);
    await w.dana.mutation(api.engineeringOsLibrary.endUse, { workspaceId: w.workspaceId, operationId: w.op(), roleId: CAREFUL_PLANNER, skillSlug: CHANNEL_SKILL, version: 1, reason: "Enough" });
    expect(await why(CAREFUL_PLANNER)).toMatch(/switched off on purpose/);
  });
});

describe("what a page is told it may offer", () => {
  it("is what would work now, not what is merely allowed", async () => {
    const w = await world();
    const offered = async (roleId: string) => (await w.dana.query(api.engineeringOsLibrary.agent, { workspaceId: w.workspaceId, roleId })).skills.filter((row) => row.runnable).map((row) => row.slug);
    expect([await offered(STRATEGIST), await offered("advisor"), await offered("director")]).toEqual([[CHANNEL_SKILL], [], [EXAMPLE_SKILL]]);
    await w.move(STRATEGIST, "archived");
    expect(await offered(STRATEGIST)).toEqual([]);
    const seen = await w.dana.query(api.engineeringOsLibrary.agent, { workspaceId: w.workspaceId, roleId: STRATEGIST });
    expect(seen).toMatchObject({ home: STRATEGIST, plannedFor: null, runnable: 0, work: [{ client: "Meridian Advisory (fictional)", agentId: STRATEGIST }, {}] });
    expect(await w.dana.query(api.engineeringOsLibrary.agent, { workspaceId: w.workspaceId, roleId: "creator" })).toMatchObject({ name: "Marketer", home: null, plannedFor: "21" });
  });

  it("answers a mistyped address with Not found, never a fault", async () => {
    const w = await world();
    for (const work of [w.dana.query(api.engineeringOsLibrary.output, { workspaceId: w.workspaceId, workId: "nonsense" }), w.dana.query(api.engineeringOsLibrary.transfer, { workspaceId: w.workspaceId, transferId: "nonsense" }), w.dana.query(api.engineeringOsLibrary.skill, { workspaceId: w.workspaceId, key: "nonsense" }), w.dana.query(api.engineeringOsLibrary.agent, { workspaceId: w.workspaceId, roleId: "nobody" })]) expect(await message(work)).toBe(NOT_FOUND);
  });
});

describe("who may", () => {
  const asks = (w: World, workspaceId = w.workspaceId): [string, (who: World["dana"]) => Promise<unknown>][] => {
    const operationId = "not-allowed-1";
    return [
      ["change", (who) => who.mutation(api.engineeringOsLibrary.changeState, { workspaceId, operationId, kind: "agent", key: STRATEGIST, to: "archived", reason: "Mine now", expectedRevision: 0, previewDigest: "x", confirmed: true })],
      ["preview", (who) => who.query(api.engineeringOsLibrary.preview, { workspaceId, kind: "agent", key: STRATEGIST, to: "archived" })],
      ["review", (who) => who.mutation(api.engineeringOsLibrary.review, { workspaceId, operationId, kind: "agent", key: STRATEGIST, note: "Fine", expectedRevision: 1 })],
      ["start", (who) => who.mutation(api.engineeringOsLibrary.start, { workspaceId, operationId, sourceRoleId: STRATEGIST, targetRoleId: CAREFUL_PLANNER, skillSlug: CHANNEL_SKILL, version: 1, intent: "transfer", reason: "Mine now" })],
      ["end use", (who) => who.mutation(api.engineeringOsLibrary.endUse, { workspaceId, operationId, roleId: "director", skillSlug: EXAMPLE_SKILL, version: 1, reason: "Mine now" })],
      ["run", (who) => who.mutation(api.engineeringOsLibrary.runExample, { workspaceId, roleId: STRATEGIST, skillSlug: CHANNEL_SKILL, version: 1 })],
    ];
  };

  it("support staff see nothing of it and can change nothing, whatever else they were given", async () => {
    const w = await world();
    for (const [name, ask] of asks(w)) expect(await message(ask(w.rio)), name).toBe(NOT_FOUND);
    for (const ask of [w.rio.query(api.engineeringOsLibrary.agent, { workspaceId: w.workspaceId, roleId: STRATEGIST }), w.rio.query(api.engineeringOsLibrary.skill, { workspaceId: w.workspaceId, key: PLAN_KEY })]) expect(await message(ask)).toBe(NOT_FOUND);
  });

  it("someone who may only look sees it without actions", async () => {
    const w = await world();
    await w.move(STRATEGIST, "archived");
    await w.t.run(async (ctx) => {
      const row = await ctx.db.query("members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", w.workspaceId).eq("userId", "dana")).unique();
      await ctx.db.patch(row!._id, { role: "viewer" });
    });
    expect(await w.dana.query(api.engineeringOsLibrary.agent, { workspaceId: w.workspaceId, roleId: STRATEGIST })).toMatchObject({ operator: false, state: "archived", moves: [], triggers: [{ state: "paused", reason: null }] });
    expect(await w.dana.query(api.engineeringOsLibrary.skill, { workspaceId: w.workspaceId, key: "offer-intelligence@1" })).toMatchObject({ toolNames: [], tools: 3, targets: [] });
  });

  it("strangers, another workspace, an ordinary one, and an ended grant get nothing at all", async () => {
    const w = await world();
    const theirs = (await w.rows("engineeringOsWork")).find((row) => row.workspaceId === w.harborline)!;
    const before = JSON.stringify([await w.rows("agentLifecycles"), await w.rows("engineeringOsGrants"), await w.rows("engineeringOsEvents")]);
    for (const [name, ask] of asks(w)) for (const who of [w.sol, w.t as never]) expect(await message(ask(who)), name).toBe(NOT_FOUND);
    for (const workspaceId of [w.harborline, w.own.dana]) for (const [name, ask] of asks(w, workspaceId)) expect(await message(ask(w.dana)), name).toBe(NOT_FOUND);
    // A copied id from another workspace opens nothing here.
    expect(await message(w.dana.query(api.engineeringOsLibrary.output, { workspaceId: w.workspaceId, workId: theirs._id }))).toBe(NOT_FOUND);
    await w.t.run((ctx) => ctx.db.patch(w.grantId, { revokedAt: NOW }));
    for (const [name, ask] of asks(w)) expect(await message(ask(w.dana)), name).toBe(NOT_FOUND);
    expect(JSON.stringify([await w.rows("agentLifecycles"), await w.rows("engineeringOsGrants"), await w.rows("engineeringOsEvents")])).toBe(before);
  });

  it("another workspace's transfer cannot be read, compared, approved, cancelled or reversed", async () => {
    const w = await world();
    const transferId = await w.done("transfer");
    await w.t.run((ctx) => ctx.db.patch(transferId, { workspaceId: w.harborline }));
    const args = { workspaceId: w.workspaceId, operationId: "copied-id-1", transferId };
    expect(await message(w.dana.query(api.engineeringOsLibrary.transfer, { workspaceId: w.workspaceId, transferId }))).toBe(NOT_FOUND);
    expect(await message(w.dana.mutation(api.engineeringOsLibrary.compare, args))).toBe(NOT_FOUND);
    expect(await message(w.dana.mutation(api.engineeringOsLibrary.approve, { ...args, evidenceDigest: "x", note: "yes", confirmed: true }))).toBe(NOT_FOUND);
    expect(await message(w.dana.mutation(api.engineeringOsLibrary.cancel, { ...args, reason: "yes" }))).toBe(NOT_FOUND);
    expect(await message(w.dana.mutation(api.engineeringOsLibrary.reverse, { ...args, expectedOwnerRevision: 1, reason: "yes" }))).toBe(NOT_FOUND);
    // And the use it once allowed no longer counts here.
    expect(await w.enqueue(CAREFUL_PLANNER)).toEqual({ ok: false, reason: "not_bound" });
  });
});

describe("the library", () => {
  it("shows the 14, the test doubles apart and marked, and the four other catalog agents", async () => {
    const w = await world();
    const seen = await w.dana.query(api.engineeringOsLibrary.library, { workspaceId: w.workspaceId });
    expect(seen.agents.filter((row) => !row.double)).toHaveLength(14);
    expect(seen.agents.filter((row) => row.double).map((row) => row.name)).toEqual(["Careful planner", "Click counter"]);
    expect(seen.legacy.map((row) => row.name)).toEqual(["Starter", "Keeper", "Expander", "Operator"]);
    expect(seen.agents.filter((row) => row.name === "Marketer")).toHaveLength(1);
    expect(seen.agents.some((row) => row.name === "Creator")).toBe(false);
    const strategist = seen.agents.find((row) => row.id === STRATEGIST)!;
    expect(strategist).toMatchObject({ readiness: "product", owned: 10, shared: 0, triggers: 1, lastRun: { at: expect.any(Number), status: "done" } });
    expect(seen.skills).toHaveLength(REGISTRY.contracts.length);
    expect(seen.skills.filter((row) => row.tests === "failing")).toEqual([]);
    // No prompt, input or credential leaves the server.
    expect(JSON.stringify(seen)).not.toMatch(/payload|"ticket"|grantId|"system"/);
  });

  it("a reset lists and removes what the library added, and nothing else", async () => {
    const w = await world();
    await w.done("transfer");
    await w.queued();
    await w.settle();
    const look = { target: LOCAL, fixture: "meridian" as const };
    const shown = await w.t.mutation(internal.engineeringOsFixtures.reset, look);
    if (shown.state !== "preview") throw new Error(JSON.stringify(shown));
    expect(shown.confirmation).not.toBe("remove 59 meridian records");
    expect(await w.t.mutation(internal.engineeringOsFixtures.reset, { ...look, confirm: "remove 59 meridian records" })).toMatchObject({ state: "refused" });
    expect(await w.t.mutation(internal.engineeringOsFixtures.reset, { ...look, confirm: shown.confirmation })).toMatchObject({ state: "removed" });
    for (const table of ["engineeringOsWork", "engineeringOsGrants", "engineeringOsTransfers", "engineeringOsOwners", "engineeringOsEvents"] as const) expect((await w.rows(table)).filter((row) => row.workspaceId === w.workspaceId), table).toEqual([]);
    expect((await w.rows("engineeringOsGrants")).filter((row) => row.workspaceId === w.harborline && !isSimulated(row.skillSlug))).toHaveLength(3);
  });

  it("changes nothing in ordinary organizations or the shared catalog", async () => {
    const w = await world();
    const shared = () => w.t.run(async (ctx) => JSON.stringify([await ctx.db.query("agents").collect(), await ctx.db.query("skills").collect(), await ctx.db.query("workspaceAgents").collect(), await ctx.db.query("agentRuns").collect()]));
    const before = await shared();
    await w.done("transfer");
    await w.move(STRATEGIST, "archived");
    await w.settle();
    expect(await shared()).toBe(before);
    expect((await w.dana.query(api.workspace.shell, { workspaceId: w.own.dana })).agents).toHaveLength(7);
    await w.dana.mutation(api.workspace.setAgentState, { workspaceId: w.own.dana, slug: STRATEGIST, state: "on" });
  });
});
