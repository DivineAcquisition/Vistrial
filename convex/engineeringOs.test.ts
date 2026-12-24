/**
 * @vitest-environment edge-runtime
 *
 * Engineering OS isolation (docs/engineering-os/isolation.md): who may open it, that a synthetic workspace can
 * neither be reached by accident nor reach anything outside, and that seeding and resetting touch only their own
 * rows. Every request to the network fails the test.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { DEV_DEPLOYMENT_URL, PRODUCTION_DEPLOYMENT_URL as PRODUCTION } from "./lib/authIssuers";
import { ARCHIVED_WORDS } from "./lib/builders";
import { GUARDED } from "./lib/clientGuard";
import { engineeringOsDecision, type EngineeringOsAction } from "./lib/engineeringOs/access";
import { CHILD_TABLES, WORKSPACE_TABLES } from "./lib/engineeringOs/dependents";
import { mayRun, queueTicket } from "./lib/engineeringOs/dispatch";
import { SYNTHETIC_WORDS, environmentDecision } from "./lib/engineeringOs/environment";
import { FIXTURES, HARBORLINE_PERSON, capacityTargetCents } from "./lib/engineeringOs/fixtures";
import { NOT_FOUND } from "./lib/errors";
import schema from "./schema";
import { OWNER_USER_ID } from "./staffAdmin";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const makeTester = () => convexTest(schema, modules);
type Tester = ReturnType<typeof makeTester>;

const LOCAL = "http://127.0.0.1:3210";
const ELSEWHERE = "https://happy-otter-12.convex.cloud";
const NOW = Date.UTC(2026, 11, 23, 15);
const HOUR = 3_600_000;

const network = vi.fn(() => {
  throw new Error("A provider was called.");
});

/** Dana is the operator, Rio reads, Milo has no grant, Sol works elsewhere. All invented. */
const person = (subject: string, secondFactor: boolean | string = true) => ({
  subject,
  email: `${subject}@example.com`,
  name: subject,
  issuer: "https://clerk.vistrial.test",
  tokenIdentifier: `https://clerk.vistrial.test|${subject}`,
  secondFactor,
});

function switchOn(deployment = LOCAL) {
  vi.stubEnv("CONVEX_CLOUD_URL", deployment);
  vi.stubEnv("ENGINEERING_OS", "development");
  vi.stubEnv("ENGINEERING_OS_DEPLOYMENT", deployment);
}

async function message(work: Promise<unknown>) {
  try {
    await work;
  } catch (error) {
    const data = (error as { data?: { message?: unknown } }).data;
    return typeof data?.message === "string" ? data.message : String(error);
  }
  throw new Error("expected a refusal");
}

async function grant(t: Tester, userId: string, workspaceId: Id<"workspaces">, hours = 4) {
  return t.run((ctx) => ctx.db.insert("staffAccessGrants", { staffUserId: userId, workspaceId, reason: "Engineering OS test", startsAt: Date.now(), expiresAt: Date.now() + hours * HOUR }));
}

/** Ordinary organizations for the people, the two seeded fixtures, and grants for Dana and Rio on Meridian. */
async function world() {
  const t = makeTester();
  const own: Record<string, Id<"workspaces">> = {};
  for (const name of ["dana", "rio", "milo", "sol"]) own[name] = await t.withIdentity(person(name)).mutation(api.workspace.create, { name: `${name} and co` });
  const seeded = await t.mutation(internal.engineeringOsFixtures.seed, { target: LOCAL, operator: "dana", reader: "rio" });
  const [meridian, harborline] = seeded.fixtures.map((row) => row.workspaceId);
  await t.run(async (ctx) => {
    await ctx.db.insert("staff", { userId: "dana", role: "platform_admin" });
    await ctx.db.insert("staff", { userId: "rio", role: "service_team" });
  });
  const danaGrant = await grant(t, "dana", meridian);
  await grant(t, "rio", meridian);
  const fixtures = await t.run((ctx) => ctx.db.query("engineeringOsFixtures").collect());
  const idOf = (key: string) => fixtures.find((row) => row.fixture === key)!._id;
  return { t, own, seeded, meridian, harborline, danaGrant, example: idOf("meridian"), theirs: idOf("harborline"), dana: t.withIdentity(person("dana")), rio: t.withIdentity(person("rio")), milo: t.withIdentity(person("milo")) };
}
type World = Awaited<ReturnType<typeof world>>;

const why = (w: World, userId: string, action: EngineeringOsAction = "read", more: { workspaceId?: Id<"workspaces">; fixtureId?: Id<"engineeringOsFixtures"> } = {}) =>
  w.t.run(async (ctx) => {
    const decision = await engineeringOsDecision(ctx, { workspaceId: w.meridian, userId, action, ...more });
    return decision.ok ? "allowed" : decision.reason;
  });

/** Every row in every table, so anything added, removed or changed is found. */
const everything = (t: Tester) =>
  t.run(async (ctx) => {
    const out: Record<string, string[]> = {};
    for (const table of Object.keys(schema.tables)) out[table] = (await ctx.db.query(table as TableNames).collect()).map((row) => JSON.stringify(row));
    out.scheduled = (await ctx.db.system.query("_scheduled_functions").collect()).map((row) => row._id as string);
    return out;
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  network.mockClear();
  vi.stubGlobal("fetch", network);
  switchOn();
});
afterEach(() => {
  // Nothing in any case here may ask the network for anything.
  expect(network).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("where it may exist", () => {
  const decide = (flag: string | undefined, pairedWith: string | undefined, deployment: string | undefined) => {
    const decision = environmentDecision({ flag, pairedWith, deployment });
    return decision.ok ? "on" : decision.reason;
  };

  it("is on only with the exact value, on a development deployment, paired with itself", () => {
    expect(decide("development", LOCAL, LOCAL)).toBe("on");
    expect(decide("development", DEV_DEPLOYMENT_URL, DEV_DEPLOYMENT_URL)).toBe("on");
    for (const flag of [undefined, ""]) expect(decide(flag, LOCAL, LOCAL)).toBe("flag_off");
    for (const flag of ["true", "1", "on", "Development", " development", "production"]) expect(decide(flag, LOCAL, LOCAL), flag).toBe("flag_invalid");
    expect(decide("development", undefined, LOCAL)).toBe("pair_mismatch");
    expect(decide("development", DEV_DEPLOYMENT_URL, LOCAL)).toBe("pair_mismatch");
    expect(decide("development", LOCAL, undefined)).toBe("deployment_unknown");
  });

  it("is on where the live site is, until it is set to off there", () => {
    for (const flag of [undefined, "", "development", "anything"]) expect(decide(flag, undefined, PRODUCTION), flag).toBe("on");
    expect(decide("off", undefined, PRODUCTION)).toBe("flag_off");
    expect(decide("off", PRODUCTION, PRODUCTION)).toBe("flag_off");
  });

  it("is refused anywhere else, however it is set", () => {
    for (const url of [ELSEWHERE, `${PRODUCTION}.example.com`, PRODUCTION.replace("https", "http"), `${DEV_DEPLOYMENT_URL}.example.com`, "http://127.0.0.1:3210.example.com", "https://127.0.0.1:3210", "http://10.0.0.4:3210"]) {
      expect(decide("development", url, url), url).toBe("not_development");
    }
  });
});

describe("the flag and the environment", () => {
  it.each([
    ["absent", () => vi.stubEnv("ENGINEERING_OS", undefined)],
    ["false", () => vi.stubEnv("ENGINEERING_OS", "false")],
    ["invalid", () => vi.stubEnv("ENGINEERING_OS", "yes please")],
    ["another deployment, with the flag on", () => switchOn(ELSEWHERE)],
    ["the live deployment, set to off", () => { switchOn(PRODUCTION); vi.stubEnv("ENGINEERING_OS", "off"); }],
    ["paired with another backend", () => vi.stubEnv("ENGINEERING_OS_DEPLOYMENT", DEV_DEPLOYMENT_URL)],
    ["missing its own address", () => vi.stubEnv("CONVEX_CLOUD_URL", undefined)],
  ])("%s: no entry, no data, no write, no seed and no reset", async (_, change) => {
    const w = await world();
    expect((await w.dana.query(api.engineeringOs.capability, { workspaceId: w.meridian })).available).toBe(true);
    change();
    const before = await everything(w.t);
    // In an ordinary organization the way in is simply not offered. The synthetic one is not there at all.
    expect(await w.dana.query(api.engineeringOs.capability, { workspaceId: w.own.dana })).toEqual({ available: false });
    expect(await message(w.dana.query(api.engineeringOs.overview, { workspaceId: w.meridian }))).toBe(NOT_FOUND);
    expect(await message(w.dana.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: w.example }))).toBe(NOT_FOUND);
    expect(await message(w.dana.query(api.workspace.shell, { workspaceId: w.meridian }))).toBe(NOT_FOUND);
    expect(await message(w.dana.query(api.clients.list, { workspaceId: w.meridian }))).toBe(NOT_FOUND);
    const mine = await w.dana.query(api.organizations.mine, {});
    expect(JSON.stringify(mine)).not.toMatch(/synthetic|Meridian/);
    expect(mine.organizations.map((row) => row.name)).toEqual(["dana and co"]);
    for (const target of [LOCAL, PRODUCTION, DEV_DEPLOYMENT_URL]) {
      expect(await message(w.t.mutation(internal.engineeringOsFixtures.seed, { target, operator: "dana" }))).toMatch(/^Refused/);
      expect(await message(w.t.query(internal.engineeringOsFixtures.inspect, { target }))).toMatch(/^Refused/);
      expect(await message(w.t.mutation(internal.engineeringOsFixtures.reset, { target, fixture: "meridian", confirm: "remove 59 meridian records" }))).toMatch(/^Refused/);
    }
    expect(await everything(w.t)).toEqual(before);
  });

  it("counts a changed setting at once, both ways", async () => {
    const w = await world();
    vi.stubEnv("ENGINEERING_OS", "false");
    expect(await why(w, "dana")).toBe("flag_invalid");
    switchOn();
    expect(await why(w, "dana")).toBe("allowed");
  });
});

describe("the desk at admin.vistrial.io/admin/os", () => {
  const open = (caller: World["dana"], workspaceId: Id<"workspaces">, more: { reason?: string; hours?: number } = {}) => caller.mutation(api.staff.openEngineeringOs, { workspaceId, reason: "Reviewing the example", hours: 4, ...more });

  it("lists only synthetic workspaces the person is in, and opens one with a logged grant that ends", async () => {
    const w = await world();
    await w.t.run((ctx) => ctx.db.delete(w.danaGrant));
    // Not her own organization, and not the other example, which the seed keeps her out of.
    const until = async () => {
      const { workspaces } = await w.dana.query(api.staff.engineeringOsDesk, {});
      expect(workspaces.map((row) => row.workspaceId)).toEqual([w.meridian]);
      return workspaces[0].openUntil;
    };
    expect(await until()).toBeNull();
    expect(await message(w.dana.query(api.engineeringOs.overview, { workspaceId: w.meridian }))).toBe(NOT_FOUND);

    expect(await open(w.dana, w.meridian)).toEqual({ opened: true });
    expect(Math.abs((await until())! - (Date.now() + 4 * HOUR))).toBeLessThan(1000);
    await w.dana.query(api.engineeringOs.overview, { workspaceId: w.meridian });
    const log = await w.t.run((ctx) => ctx.db.query("auditLog").withIndex("by_workspace", (q) => q.eq("workspaceId", w.meridian)).collect());
    expect(log.filter((row) => row.action === "staff.grant_created")).toMatchObject([{ actorId: "dana", count: 4 }]);

    // A second press adds nothing.
    const settled = await everything(w.t);
    expect(await open(w.dana, w.meridian)).toEqual({ opened: false });
    expect(await everything(w.t)).toEqual(settled);

    vi.setSystemTime(Date.now() + 4 * HOUR + 1);
    expect(await until()).toBeNull();
    expect(await message(w.dana.query(api.engineeringOs.overview, { workspaceId: w.meridian }))).toBe(NOT_FOUND);
  });

  it("opens nothing for anyone else, nor anything else for the team", async () => {
    // Where a deployment asks the team for a second factor, one without it is a stranger too.
    vi.stubEnv("STAFF_SECOND_FACTOR", "required");
    const w = await world();
    await w.t.run((ctx) => ctx.db.delete(w.danaGrant));
    const callers = { anonymous: w.t, customer: w.milo, noSecondFactor: w.t.withIdentity(person("dana", false)) };
    const before = await everything(w.t);
    for (const [name, caller] of Object.entries(callers)) {
      expect(await message(caller.query(api.staff.engineeringOsDesk, {})), name).toBe(NOT_FOUND);
      expect(await message(caller.mutation(api.staff.openEngineeringOs, { workspaceId: w.meridian, reason: "Reviewing the example", hours: 4 })), name).toBe(NOT_FOUND);
    }
    // An ordinary organization, theirs or a customer's, is never opened from here, nor an example they are not in.
    for (const id of [w.own.dana, w.own.milo, w.harborline]) expect(await message(open(w.dana, id))).toBe(NOT_FOUND);
    expect(await message(open(w.dana, w.meridian, { reason: "short" }))).toBe("A reason is required.");
    expect(await message(open(w.dana, w.meridian, { hours: 73 }))).toContain("between 1 and 72 hours");
    vi.stubEnv("ENGINEERING_OS", undefined);
    expect(await message(w.dana.query(api.staff.engineeringOsDesk, {}))).toBe(NOT_FOUND);
    expect(await message(open(w.dana, w.meridian))).toBe(NOT_FOUND);
    expect(await everything(w.t)).toEqual(before);
  });
});

describe("who may open it", () => {
  it("shows a Platform Admin the example, and support staff nothing at all, whatever they were given", async () => {
    const w = await world();
    const seen = await w.dana.query(api.engineeringOs.overview, { workspaceId: w.meridian });
    expect(seen).toMatchObject({ canReview: true, accessEndsAt: (await w.t.run((ctx) => ctx.db.get(w.danaGrant)))!.expiresAt });
    expect(seen.examples).toHaveLength(1);
    expect(seen.examples[0]).toMatchObject({ clientName: "Meridian Advisory (fictional)", sourcePlatform: "unknown", capacityTargetCents: 3_640_000, review: null });
    expect(seen.examples[0].reports.map((row) => row.status)).toEqual(["received", "duplicate", "missingDeadline", "approvalDenied"]);
    // What the seed wrote and who by stay on the server.
    expect(Object.keys(seen.examples[0])).not.toEqual(expect.arrayContaining(["manifest"]));

    // Rio is on support, with membership, the account, the client and an open grant.
    expect(await message(w.rio.query(api.engineeringOs.overview, { workspaceId: w.meridian }))).toBe(NOT_FOUND);
    expect(await message(w.rio.query(api.staff.engineeringOsDesk, {}))).toBe(NOT_FOUND);
    expect(await message(w.rio.mutation(api.staff.openEngineeringOs, { workspaceId: w.meridian, reason: "Having a look", hours: 4 }))).toBe(NOT_FOUND);
    expect(await w.rio.query(api.engineeringOs.capability, { workspaceId: w.meridian })).toEqual({ available: false });
    // What support is for still works.
    expect(await w.rio.query(api.staff.listMine, {})).toHaveLength(1);
    expect(await message(w.rio.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: w.example }))).toBe(NOT_FOUND);
    for (const action of ["read", "review"] as const) expect(await why(w, "rio", action)).toBe("not_staff");
  });

  it("refuses everyone else, with one plain answer outside and an exact reason inside", async () => {
    // Where a deployment asks the team for a second factor, one without it is a stranger too.
    vi.stubEnv("STAFF_SECOND_FACTOR", "required");
    const w = await world();
    // Milo is given membership, the account and the client by hand, as any teammate might be, but no staff grant.
    await w.t.run(async (ctx) => {
      const workspace = (await ctx.db.get(w.meridian))!;
      const memberId = await ctx.db.insert("members", { workspaceId: w.meridian, userId: "milo", role: "member", displayName: "Milo", active: true });
      await ctx.db.insert("accountMembers", { accountId: workspace.accountId!, userId: "milo", role: "member", displayName: "Milo", active: true });
      const fixture = (await ctx.db.get(w.example))!;
      await ctx.db.insert("clientAssignments", { workspaceId: w.meridian, clientId: fixture.clientId, memberId, assignedBy: "x", assignedAt: 1 });
    });
    const callers = { anonymous: w.t, outsider: w.t.withIdentity(person("sol")), noGrant: w.milo, noSecondFactor: w.t.withIdentity(person("dana", false)), claimedAsText: w.t.withIdentity(person("dana", "true")) };
    for (const [name, caller] of Object.entries(callers)) {
      expect(await message(caller.query(api.engineeringOs.overview, { workspaceId: w.meridian })), name).toBe(NOT_FOUND);
      expect(await message(caller.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: w.example })), name).toBe(NOT_FOUND);
    }
    expect(await w.milo.query(api.engineeringOs.capability, { workspaceId: w.meridian })).toEqual({ available: false });
    expect(await why(w, "sol")).toBe("not_a_member");
    expect(await why(w, "milo")).toBe("not_staff");
    await w.t.run((ctx) => ctx.db.insert("staff", { userId: "milo", role: "platform_admin" }));
    expect(await why(w, "milo")).toBe("no_open_grant");
    // Being the Owner of an ordinary organization opens nothing there, even with a grant for it.
    await grant(w.t, "dana", w.own.dana);
    expect(await w.dana.query(api.engineeringOs.capability, { workspaceId: w.own.dana })).toEqual({ available: false });
    expect(await why(w, "dana", "read", { workspaceId: w.own.dana })).toBe("workspace_not_synthetic");
  });

  it("ends when the grant, the membership, the account place or the staff role does", async () => {
    const w = await world();
    const patch = (work: (ctx: MutationCtx) => Promise<unknown>) => w.t.run(async (ctx) => void (await work(ctx as unknown as MutationCtx)));
    const memberOf = (ctx: MutationCtx) => ctx.db.query("members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", w.meridian).eq("userId", "dana")).unique();

    await patch(async (ctx) => ctx.db.patch(w.danaGrant, { revokedAt: NOW }));
    expect(await message(w.dana.query(api.engineeringOs.overview, { workspaceId: w.meridian }))).toBe(NOT_FOUND);
    expect(await message(w.dana.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: w.example }))).toBe(NOT_FOUND);
    await patch(async (ctx) => ctx.db.patch(w.danaGrant, { revokedAt: undefined }));
    expect(await why(w, "dana")).toBe("allowed");

    await patch(async (ctx) => ctx.db.patch((await memberOf(ctx))!._id, { active: false }));
    expect(await why(w, "dana")).toBe("not_a_member");
    await patch(async (ctx) => ctx.db.patch((await memberOf(ctx))!._id, { active: true }));

    const place = (ctx: MutationCtx) => ctx.db.query("accountMembers").withIndex("by_user", (q) => q.eq("userId", "dana")).collect();
    const workspace = await w.t.run((ctx) => ctx.db.get(w.meridian));
    await patch(async (ctx) => ctx.db.patch((await place(ctx)).find((row) => row.accountId === workspace!.accountId)!._id, { active: false }));
    expect(await why(w, "dana")).toBe("not_on_account");
    await patch(async (ctx) => ctx.db.patch((await place(ctx)).find((row) => row.accountId === workspace!.accountId)!._id, { active: true }));

    vi.setSystemTime(NOW + 5 * HOUR);
    expect(await why(w, "dana")).toBe("no_open_grant");
    vi.setSystemTime(NOW);
    await w.t.mutation(internal.staffAdmin.remove, { userId: "dana" });
    expect(await why(w, "dana")).toBe("not_staff");
  });

  it("never shows or changes another workspace's record, or a client the member is not assigned to", async () => {
    const w = await world();
    const before = await w.t.run((ctx) => ctx.db.get(w.theirs));
    // Asking for theirs by its id through our own workspace, and by naming their workspace.
    expect(await message(w.dana.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: w.theirs }))).toBe(NOT_FOUND);
    expect(await message(w.dana.mutation(api.engineeringOs.markReviewed, { workspaceId: w.harborline, fixtureId: w.theirs }))).toBe(NOT_FOUND);
    expect(await message(w.dana.query(api.engineeringOs.overview, { workspaceId: w.harborline }))).toBe(NOT_FOUND);
    // A grant for the other workspace alone still does not open it.
    await grant(w.t, "dana", w.harborline);
    expect(await why(w, "dana", "read", { workspaceId: w.harborline })).toBe("not_a_member");
    expect(await why(w, "dana", "review", { fixtureId: w.theirs })).toBe("record_not_here");
    expect(await w.t.run((ctx) => ctx.db.get(w.theirs))).toEqual(before);
    expect(JSON.stringify(await w.dana.query(api.engineeringOs.overview, { workspaceId: w.meridian }))).not.toContain("Harborline");

    // A second client in the same workspace, which nobody was assigned to.
    const hidden = await w.t.run(async (ctx) => {
      const clientId = await ctx.db.insert("clients", { workspaceId: w.meridian, type: "business", name: "Hidden (fictional)", normalizedName: "hidden", status: "active", createdBy: "x", createdAt: 1, updatedAt: 1 });
      return ctx.db.insert("engineeringOsFixtures", { workspaceId: w.meridian, clientId, fixture: "meridian", version: 3, engagement: FIXTURES.harborline.engagement, manifest: [], createdAt: 1 });
    });
    expect((await w.dana.query(api.engineeringOs.overview, { workspaceId: w.meridian })).examples.map((row) => row.id)).toEqual([w.example]);
    expect(await message(w.dana.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: hidden }))).toBe(NOT_FOUND);
    expect(await why(w, "dana", "review", { fixtureId: hidden })).toBe("client_not_visible");
    expect(GUARDED).toContain("engineeringOsFixtures");
  });
});

describe("the one change", () => {
  it("marks the right example once, and it is still marked when read again", async () => {
    const w = await world();
    const before = await everything(w.t);
    expect(await w.dana.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: w.example })).toEqual({ changed: true });
    const at = (await w.t.run((ctx) => ctx.db.get(w.example)))!.reviewedAt!;
    vi.setSystemTime(NOW + HOUR);
    expect(await w.dana.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: w.example })).toEqual({ changed: false });
    const again = await w.dana.query(api.engineeringOs.overview, { workspaceId: w.meridian });
    expect(again.examples[0].review).toEqual({ at, by: "dana", you: true });
    const after = await everything(w.t);
    // One row changed, one audit row, nothing scheduled and no other table touched.
    expect(Object.keys(after).filter((table) => JSON.stringify(after[table]) !== JSON.stringify(before[table])).sort()).toEqual(["auditLog", "engineeringOsFixtures"]);
    expect(after.auditLog).toHaveLength(before.auditLog.length + 1);
    expect((await w.t.run((ctx) => ctx.db.get(w.theirs)))?.reviewedAt).toBeUndefined();
  });
});

describe("background work, checked when queued and again when run", () => {
  const queue = (w: World, userId = "dana") => w.t.run((ctx) => queueTicket(ctx, { workspaceId: w.meridian, userId, fixtureId: w.example }));
  async function ticketFor(w: World) {
    const queued = await queue(w);
    if (!queued.ok) throw new Error(queued.reason);
    vi.setSystemTime(NOW + HOUR);
    return queued.ticket;
  }
  const run = (w: World, ticket: Awaited<ReturnType<typeof ticketFor>>) => w.t.run((ctx) => mayRun(ctx, ticket));

  it("runs when nothing changed, and only an operator can queue it", async () => {
    const w = await world();
    expect(await run(w, await ticketFor(w))).toEqual({ run: true });
    expect(await queue(w, "rio")).toEqual({ ok: false, reason: "not_staff" });
  });

  it("does not run once the switch, grant, membership, client or workspace changed, and changes nothing", async () => {
    const cases: [reason: string, change: (w: World) => Promise<unknown> | unknown][] = [
      ["flag_off", () => vi.stubEnv("ENGINEERING_OS", undefined)],
      ["not_development", () => switchOn(ELSEWHERE)],
      ["no_open_grant", (w) => w.t.run((ctx) => ctx.db.patch(w.danaGrant, { revokedAt: Date.now() }))],
      ["grant_replaced", async (w) => { await w.t.run((ctx) => ctx.db.patch(w.danaGrant, { revokedAt: Date.now() })); await grant(w.t, "dana", w.meridian); }],
      ["not_staff", (w) => w.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("staff").withIndex("by_user", (q) => q.eq("userId", "dana")).unique())!._id, { role: "service_team" }))],
      ["not_a_member", (w) => w.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", w.meridian).eq("userId", "dana")).unique())!._id, { active: false }))],
      ["client_not_visible", (w) => w.t.run(async (ctx) => { for (const row of await ctx.db.query("clientAssignments").withIndex("by_workspace_member", (q) => q.eq("workspaceId", w.meridian)).collect()) await ctx.db.delete(row._id); })],
      ["workspace_archived", (w) => w.t.run((ctx) => ctx.db.patch(w.meridian, { status: "archived" }))],
      ["record_not_here", (w) => w.t.run((ctx) => ctx.db.delete(w.example))],
      ["agents_paused", (w) => w.t.run((ctx) => ctx.db.insert("workspaceControls", { workspaceId: w.meridian, agentsPaused: true }))],
      ["platform_halted", (w) => w.t.run((ctx) => ctx.db.insert("platformControls", { key: "platform", halted: true }))],
    ];
    for (const [reason, change] of cases) {
      vi.setSystemTime(NOW);
      switchOn();
      const w = await world();
      const ticket = await ticketFor(w);
      await change(w);
      const before = await everything(w.t);
      expect(await run(w, ticket)).toEqual({ run: false, reason });
      expect(await everything(w.t)).toEqual(before);
    }
  });

  it("leaves the platform halt meaning what it did: agent work stops, a person's own click does not", async () => {
    const w = await world();
    await w.dana.mutation(api.platform.setHalt, { halted: true });
    expect(await queue(w)).toEqual({ ok: false, reason: "platform_halted" });
    expect(await w.dana.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: w.example })).toEqual({ changed: true });
    expect(await w.dana.query(api.platform.get, {})).toEqual({ halted: true, platformAdmin: true });
  });
});

describe("seeding and resetting", () => {
  const seed = (t: Tester, more: Partial<{ target: string; operator: string; reader: string }> = {}) => t.mutation(internal.engineeringOsFixtures.seed, { target: LOCAL, operator: "dana", reader: "rio", ...more });
  const reset = (t: Tester, fixture: "meridian" | "harborline", confirm?: string) => t.mutation(internal.engineeringOsFixtures.reset, { target: LOCAL, fixture, ...(confirm === undefined ? {} : { confirm }) });
  const inspect = (t: Tester) => t.query(internal.engineeringOsFixtures.inspect, { target: LOCAL });

  it("seeds the same counts however often it is run", async () => {
    const w = await world();
    expect(w.seeded).toMatchObject({ state: "seeded", fixtures: [{ fixture: "meridian", records: 59 }, { fixture: "harborline", records: 23 }] });
    const before = await everything(w.t);
    expect(await seed(w.t)).toEqual({ ...w.seeded, state: "unchanged" });
    expect(await everything(w.t)).toEqual(before);
    expect((await inspect(w.t)).fixtures).toMatchObject([{ present: true, records: 59, problems: [], history: 2 }, { present: true, records: 23, problems: [], history: 0 }]);
  });

  it("previews first, then removes exactly the previewed rows, and nothing the second time", async () => {
    const w = await world();
    // A stranger with the same names, and an ordinary organization's client: both have to survive.
    const sentinel = await w.t.run(async (ctx) => {
      const workspaceId = await ctx.db.insert("workspaces", { name: FIXTURES.meridian.workspaceName, slug: "someone-elses", timezone: "UTC", status: "active", createdAt: 1 });
      const clientId = await ctx.db.insert("clients", { workspaceId: w.own.dana, type: "business", name: FIXTURES.meridian.clientName, normalizedName: "x", status: "active", createdBy: "dana", createdAt: 1, updatedAt: 1 });
      return { workspaceId, clientId };
    });
    await w.dana.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: w.example });
    const before = await everything(w.t);
    const preview = await reset(w.t, "meridian");
    expect(preview).toMatchObject({ state: "preview", removed: 0, confirmation: "remove 59 meridian records" });
    expect(await everything(w.t)).toEqual(before);
    for (const wrong of ["", "yes", "remove 23 harborline records", "remove 59 meridian records "]) expect(await reset(w.t, "meridian", wrong)).toMatchObject({ state: "refused", removed: 0 });
    expect(await everything(w.t)).toEqual(before);

    const listed = (preview as { wouldRemove: { table: string; id: string }[] }).wouldRemove;
    expect(await reset(w.t, "meridian", "remove 59 meridian records")).toMatchObject({ state: "removed", removed: 59 });
    const after = await everything(w.t);
    const gone = Object.keys(before).flatMap((table) => before[table].filter((row) => !after[table].includes(row)).map((row) => (JSON.parse(row) as { _id: string })._id));
    expect(gone.sort()).toEqual(listed.map((entry) => entry.id).sort());
    expect(await reset(w.t, "meridian", "remove 59 meridian records")).toEqual({ state: "nothing", removed: 0 });
    expect(await w.t.run(async (ctx) => [await ctx.db.get(sentinel.workspaceId), await ctx.db.get(sentinel.clientId)])).not.toContain(null);
    // The other fixture is a scope of its own.
    expect((await inspect(w.t)).fixtures).toMatchObject([{ fixture: "meridian", present: false }, { fixture: "harborline", present: true, problems: [] }]);
    expect(await message(seed(w.t))).toContain("only one of the two");
    await reset(w.t, "harborline", "remove 23 harborline records");
    expect((await seed(w.t)).state).toBe("seeded");
  });

  it("refuses to reset once anybody added a row, moved one or changed the marker", async () => {
    const cases: [words: RegExp, change: (w: World) => Promise<unknown>][] = [
      [/personalNotes .* was added by someone/, (w) => w.dana.mutation(api.personalNotes.add, { workspaceId: w.meridian, body: "Mine" })],
      [/members .* was added by someone/, (w) => w.t.run((ctx) => ctx.db.insert("members", { workspaceId: w.meridian, userId: "sol", role: "member", displayName: "Sol", active: true }))],
      [/belongs to another workspace/, (w) => w.t.run(async (ctx) => ctx.db.patch((await ctx.db.get(w.example))!.clientId, { workspaceId: w.own.dana }))],
      [/does not carry this fixture's marker/, (w) => w.t.run((ctx) => ctx.db.patch(w.meridian, { synthetic: undefined }))],
      [/Another workspace uses this fixture's account/, (w) => w.t.run(async (ctx) => ctx.db.patch(w.own.sol, { accountId: (await ctx.db.get(w.meridian))!.accountId }))],
    ];
    for (const [words, change] of cases) {
      const w = await world();
      await change(w);
      const before = await everything(w.t);
      const result = await reset(w.t, "meridian", "remove 59 meridian records");
      expect(result).toMatchObject({ state: "refused", removed: 0 });
      expect((result as { problems: string[] }).problems.join(" ")).toMatch(words);
      expect(await everything(w.t)).toEqual(before);
    }
  });

  it("refuses another target, an unknown person, a taken address and other people", async () => {
    const t = makeTester();
    for (const name of ["dana", "rio"]) await t.withIdentity(person(name)).mutation(api.workspace.create, { name });
    const empty = await everything(t);
    expect(await message(seed(t, { target: DEV_DEPLOYMENT_URL }))).toContain("does not name this deployment");
    expect(await message(seed(t, { operator: "nobody" }))).toContain("does not belong to an ordinary organization");
    expect(await message(seed(t, { reader: "dana" }))).toContain("must be two people");
    expect(await everything(t)).toEqual(empty);
    const taken = await t.run((ctx) => ctx.db.insert("workspaces", { name: "Mine", slug: FIXTURES.harborline.slug, timezone: "UTC", status: "active", createdAt: 1 }));
    expect(await message(seed(t))).toContain("already uses the address");
    expect((await t.run((ctx) => ctx.db.query("engineeringOsFixtures").collect())).length).toBe(0);
    await t.run((ctx) => ctx.db.delete(taken));
    await seed(t);
    expect(await message(t.mutation(internal.engineeringOsFixtures.seed, { target: LOCAL, operator: "rio" }))).toContain("other people");
  });

  it("knows every table a workspace can have rows in, so a new one cannot be missed", () => {
    const direct: string[] = [];
    const children: string[] = [];
    for (const [name, table] of Object.entries(schema.tables)) {
      const definition = table as unknown as { validator: { fields?: Record<string, unknown> }; " indexes"(): { indexDescriptor: string; fields: string[] }[] };
      if (!definition.validator.fields?.workspaceId) continue;
      const usable = definition[" indexes"]().filter((index) => index.fields[0] === "workspaceId").map((index) => index.indexDescriptor);
      if (!usable.length) children.push(name);
      else {
        direct.push(name);
        expect(usable, name).toContain(WORKSPACE_TABLES.find(([known]) => known === name)?.[1]);
      }
    }
    expect(WORKSPACE_TABLES.map(([name]) => name).sort()).toEqual(direct.sort());
    expect([...CHILD_TABLES].filter((name) => name !== "crmPendingInstalls").sort()).toEqual(children.sort());
  });
});

describe("nothing leaves a synthetic workspace", () => {
  type Registered = { isPublic?: boolean; isMutation?: boolean; isAction?: boolean; exportArgs?: () => string; _handler?: (ctx: unknown, args: unknown) => Promise<unknown> };

  async function publicFunctions(kind: "isMutation" | "isAction") {
    const out: { name: string; fn: Registered }[] = [];
    for (const [path, load] of Object.entries(modules)) {
      if (path.includes("/_generated/")) continue;
      for (const [name, value] of Object.entries((await load()) as Record<string, unknown>)) {
        const fn = value as Registered;
        if (typeof value !== "function" || !fn.isPublic || !fn[kind] || !fn._handler) continue;
        if (!JSON.parse(fn.exportArgs?.() ?? "{}").value?.workspaceId) continue;
        out.push({ name: `${path.slice(2, -3)}:${name}`, fn });
      }
    }
    return out;
  }

  it("refuses every ordinary change and every action there, even to an Owner, whatever is added later", { timeout: 30_000 }, async () => {
    /** A person's own notes and choices, which reach nobody. A new name here needs a reason. */
    const PERSONAL = new Set(["settings:rememberMe", "settings:setMyPreferences", "agentWaitlist:toggle", "home:visit", "briefing:markSeen", "personalNotes:add", "personalNotes:update", "personalNotes:remove", ...["create", "rename", "remove", "addItem", "removeItem"].map((name) => `collections:${name}`)]);
    const w = await world();
    await w.t.run(async (ctx) => {
      const row = await ctx.db.query("members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", w.meridian).eq("userId", "dana")).unique();
      await ctx.db.patch(row!._id, { role: "owner" });
    });
    const mutations = (await publicFunctions("isMutation")).filter(({ name }) => !name.startsWith("staff:"));
    const actions = await publicFunctions("isAction");
    expect(mutations.length).toBeGreaterThan(80);
    expect(actions.length).toBeGreaterThan(10);
    const open: string[] = [];
    await w.dana.run(async (ctx) => {
      for (const { name, fn } of mutations) {
        const said = await message(fn._handler!(ctx, { workspaceId: w.meridian }).then(() => Promise.reject(new Error("ran"))));
        if (said !== SYNTHETIC_WORDS) open.push(name);
      }
    });
    for (const { name, fn } of actions) {
      const ctx = { auth: { getUserIdentity: async () => person("dana") }, runQuery: (ref: typeof internal.access.memberRole, args: { workspaceId: Id<"workspaces">; userId: string }) => w.t.query(ref, args), runMutation: () => { throw new Error("wrote"); }, runAction: () => { throw new Error("acted"); } };
      const said = await message(fn._handler!(ctx, { workspaceId: w.meridian }));
      if (said !== SYNTHETIC_WORDS) open.push(name);
    }
    expect(open.filter((name) => !PERSONAL.has(name)).sort()).toEqual([...["add", "read"].map((name) => `engagementFiles:${name}`), ...["acceptMilestone", "askDisclosure", "create", "decideDisclosure", "link", "move", "reopenMilestone", "reviewCriterion", "saveMilestone", "setBlocker", "setPricing", "unlink", "update"].map((name) => `engagements:${name}`), "engineeringOs:markReviewed", ...["cancel", "pause", "propose", "resume", "retry", "start"].map((name) => `engineeringOsDirector:${name}`), ...["approve", "cancel", "changeState", "compare", "endUse", "reverse", "review", "runExample", "start"].map((name) => `engineeringOsLibrary:${name}`)]);
  });

  it("is left alone by every scheduled job, and no agent can be started in it", async () => {
    const w = await world();
    vi.stubEnv("AUTUMN_MODE", "test");
    vi.stubEnv("AUTUMN_TEST_SECRET_KEY", "am_sk_test_synthetic");
    await w.t.run(async (ctx) => {
      // As open to work as it could be made by hand: agents linked and on, the weekly plan and trend posts on, an Owner.
      const agents = await ctx.db.query("agents").collect();
      for (const agent of agents) await ctx.db.insert("workspaceAgents", { workspaceId: w.meridian, agentId: agent._id, state: "on", updatedAt: 1, updatedBy: "x" });
      const settings = await ctx.db.query("workspaceSettings").withIndex("by_workspace", (q) => q.eq("workspaceId", w.meridian)).unique();
      await ctx.db.patch(settings!._id, { weeklyPlan: true, trendPosts: true });
      const member = await ctx.db.query("members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", w.meridian).eq("userId", "dana")).unique();
      await ctx.db.patch(member!._id, { role: "owner" });
    });
    const ours = (all: Record<string, string[]>) => Object.fromEntries(Object.entries(all).map(([table, rows]) => [table, rows.filter((row) => row.includes(w.meridian))]));
    const before = ours(await everything(w.t));
    for (const job of [internal.planner.weekly, internal.planner.monthly, internal.briefing.sweep, internal.firstPackage.startWaiting, internal.dealmakerProof.weekly, internal.objectionPlaybook.weekly, internal.proposalPage.nudges, internal.autoBriefs.sweep, internal.endOfDay.sweep, internal.organizationsMigration.backfillIfNeeded, internal.clientsMigration.backfillIfNeeded, internal.agentsMigration.backfillIfNeeded]) {
      await w.t.mutation(job as typeof internal.planner.weekly, {});
    }
    expect(ours(await everything(w.t))).toEqual(before);
    expect(await message(w.dana.mutation(api.runs.start, { workspaceId: w.meridian, agentSlug: "growth-architect", skillSlug: "offer-intelligence" }))).toBe(SYNTHETIC_WORDS);
    expect((await w.t.run((ctx) => ctx.db.query("agentRuns").collect())).filter((row) => row.workspaceId === w.meridian)).toEqual([]);
  });

  it("keeps its people out of the way: Members only, with no address to write to, and one that can never sign in", async () => {
    const w = await world();
    const people = await w.t.run(async (ctx) => [...(await ctx.db.query("members").collect()), ...(await ctx.db.query("accountMembers").collect())]);
    const synthetic = await w.t.run(async (ctx) => (await ctx.db.query("workspaces").collect()).filter((row) => row.synthetic).map((row) => [row._id, row.accountId]).flat());
    const planted = people.filter((row) => synthetic.includes("workspaceId" in row ? row.workspaceId : row.accountId));
    expect(planted).toHaveLength(8);
    for (const row of planted) expect([row.role, row.email]).toEqual(["member", undefined]);
    expect(HARBORLINE_PERSON).toMatch(/^engineering-os-fixture\|/);
  });

  it("keeps an archived one answering as archived", async () => {
    const w = await world();
    await w.t.run((ctx) => ctx.db.patch(w.meridian, { status: "archived" }));
    expect(await message(w.dana.mutation(api.engineeringOs.markReviewed, { workspaceId: w.meridian, fixtureId: w.example }))).toBe(ARCHIVED_WORDS);
    expect(await why(w, "dana")).toBe("workspace_archived");
  });
});

describe("the ordinary product beside it", () => {
  it("works out the capacity target from the client's own inputs", () => {
    expect(capacityTargetCents(FIXTURES.meridian.engagement)).toBe(5 * (5 - 1) * 3500 * 52);
    expect(capacityTargetCents(FIXTURES.meridian.engagement) / 100).toBe(36_400);
  });

  it("opens a person's own organization first, and leaves theirs able to change as before", async () => {
    const w = await world();
    const mine = await w.dana.query(api.organizations.mine, {});
    // The example is on the team's address, never among the organizations in the app.
    expect(mine.organizations.map((row) => row.name)).toEqual(["dana and co"]);
    expect(mine.accounts).toHaveLength(1);
    expect((await w.dana.query(api.workspace.mine, {}))?.workspaceId).toBe(w.own.dana);
    await w.dana.mutation(api.workspace.setAgentState, { workspaceId: w.own.dana, slug: "growth-architect", state: "on" });
    expect(await w.dana.mutation(api.clients.create, { workspaceId: w.own.dana, type: "business", name: "Ordinary", business: {} })).toBeTruthy();
  });
});

describe("on the live deployment", () => {
  const live = () => {
    vi.stubEnv("CONVEX_CLOUD_URL", PRODUCTION);
    vi.stubEnv("ENGINEERING_OS", undefined);
    vi.stubEnv("ENGINEERING_OS_DEPLOYMENT", undefined);
  };
  const ensure = (t: Tester) => t.mutation(internal.engineeringOsFixtures.ensureLive, {});
  /** The owner and a customer, each with an organization of their own, and somebody from support. */
  async function site() {
    live();
    const t = makeTester();
    const owner = t.withIdentity(person(OWNER_USER_ID, false));
    const customer = t.withIdentity(person("customer", false));
    const own = await owner.mutation(api.workspace.create, { name: "The owner's own" });
    const theirs = await customer.mutation(api.workspace.create, { name: "A real customer" });
    await t.mutation(internal.staffAdmin.enroll, { userId: "support", role: "service_team" });
    return { t, owner, customer, support: t.withIdentity(person("support", false)), own, theirs };
  }

  it("waits for the owner, plants the example once, and opens it for a first look that ends", async () => {
    const s = await site();
    expect(await ensure(s.t)).toEqual({ state: "waiting" });
    await s.t.mutation(internal.staffAdmin.ensureOwner, {});
    expect(await ensure(s.t)).toEqual({ state: "planted" });
    const before = await everything(s.t);
    expect(await ensure(s.t)).toEqual({ state: "unchanged" });
    expect(await everything(s.t)).toEqual(before);

    const desk = await s.owner.query(api.staff.engineeringOsDesk, {});
    expect(desk.workspaces).toMatchObject([{ name: FIXTURES.meridian.workspaceName }]);
    expect(Math.round((desk.workspaces[0].openUntil! - NOW) / HOUR)).toBe(72);
    const workspaceId = desk.workspaces[0].workspaceId;
    const { clients } = await s.owner.query(api.engagements.clients, { workspaceId });
    expect(clients).toMatchObject([{ name: FIXTURES.meridian.clientName, engagements: 2 }]);
    vi.setSystemTime(NOW + 73 * HOUR);
    expect(await message(s.owner.query(api.engagements.clients, { workspaceId }))).toBe(NOT_FOUND);
    await s.owner.mutation(api.staff.openEngineeringOs, { workspaceId, reason: "Another look", hours: 4 });
    expect((await s.owner.query(api.engagements.clients, { workspaceId })).clients).toHaveLength(1);
  });

  it("never reaches a customer's organization, nor lets a customer or support staff reach it", async () => {
    const s = await site();
    await s.t.mutation(internal.staffAdmin.ensureOwner, {});
    await ensure(s.t);
    const [{ workspaceId }] = (await s.owner.query(api.staff.engineeringOsDesk, {})).workspaces;
    for (const caller of [s.customer, s.support, s.t]) {
      expect(await message(caller.query(api.staff.engineeringOsDesk, {}))).toBe(NOT_FOUND);
      expect(await message(caller.query(api.engagements.clients, { workspaceId }))).toBe(NOT_FOUND);
    }
    expect((await s.customer.query(api.organizations.mine, {})).organizations.map((row) => row.name)).toEqual(["A real customer"]);
    expect((await s.owner.query(api.organizations.mine, {})).organizations.map((row) => row.name)).toEqual(["The owner's own"]);
    // Even with a staff grant, a real organization has no Engineering OS, and neither has the owner's own.
    await s.owner.mutation(api.staff.grant, { workspaceId: s.theirs, reason: "Helping the customer", hours: 4 });
    for (const real of [s.theirs, s.own]) {
      expect(await message(s.owner.query(api.engagements.clients, { workspaceId: real }))).toBe(NOT_FOUND);
      expect(await message(s.owner.mutation(api.staff.openEngineeringOs, { workspaceId: real, reason: "Trying this", hours: 4 }))).toBe(NOT_FOUND);
    }
    // And the example still refuses every ordinary change, so nothing in it can be sent, run or charged.
    await s.t.run(async (ctx) => {
      const row = await ctx.db.query("members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspaceId).eq("userId", OWNER_USER_ID)).unique();
      await ctx.db.patch(row!._id, { role: "owner" });
    });
    expect(await message(s.owner.mutation(api.clients.create, { workspaceId, type: "business", name: "X", business: {} }))).toBe(SYNTHETIC_WORDS);
  });

  it("goes at once when it is set to off, and does nothing on any other deployment", async () => {
    const s = await site();
    await s.t.mutation(internal.staffAdmin.ensureOwner, {});
    for (const url of [LOCAL, DEV_DEPLOYMENT_URL, ELSEWHERE]) {
      switchOn(url);
      expect(await ensure(s.t), url).toEqual({ state: "elsewhere" });
    }
    live();
    await ensure(s.t);
    vi.stubEnv("ENGINEERING_OS", "off");
    expect(await message(s.owner.query(api.staff.engineeringOsDesk, {}))).toBe(NOT_FOUND);
    expect(await ensure(s.t)).toEqual({ state: "elsewhere" });
  });

  it("replaces an older version of the example and nothing else, and leaves one with something unexpected in it alone", async () => {
    const s = await site();
    await s.t.mutation(internal.staffAdmin.ensureOwner, {});
    await ensure(s.t);
    const others = await s.t.run(async (ctx) => (await ctx.db.query("workspaces").collect()).filter((row) => !row.synthetic));
    const older = () => s.t.run(async (ctx) => {
      for (const row of await ctx.db.query("engineeringOsFixtures").collect()) await ctx.db.patch(row._id, { version: 1 });
      for (const row of await ctx.db.query("workspaces").collect()) if (row.synthetic) await ctx.db.patch(row._id, { synthetic: { ...row.synthetic, version: 1 } });
    });
    await older();
    expect(await ensure(s.t)).toEqual({ state: "planted" });
    const after = await s.t.run((ctx) => ctx.db.query("workspaces").collect());
    expect(after.filter((row) => row.synthetic)).toHaveLength(2);
    expect(after.filter((row) => !row.synthetic)).toEqual(others);
    expect((await s.owner.query(api.staff.engineeringOsDesk, {})).workspaces).toHaveLength(1);

    await older();
    const { workspaceId } = await s.t.run(async (ctx) => (await ctx.db.query("engineeringOsFixtures").collect())[0]);
    await s.t.run((ctx) => ctx.db.insert("clients", { workspaceId, type: "business", name: "Added", normalizedName: "added", status: "active", createdBy: "x", createdAt: 1, updatedAt: 1 }));
    const before = await everything(s.t);
    expect(await ensure(s.t)).toMatchObject({ state: "refused" });
    expect(await everything(s.t)).toEqual(before);
  });
});
