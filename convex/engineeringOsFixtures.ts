/**
 * Seeds, inspects and resets the synthetic workspaces of Engineering OS, from the command line:
 *
 *   npx convex run engineeringOsFixtures:seed '{"target":"<this deployment>","operator":"<user id>"}'
 *   npx convex run engineeringOsFixtures:inspect '{"target":"<this deployment>"}'
 *   npx convex run engineeringOsFixtures:reset '{"target":"<this deployment>","fixture":"meridian"}'
 *
 * All internal: no browser and no signed-in person can call them. Each refuses unless Engineering OS is on for this
 * very deployment and `target` names it. A fixture is known by its marker and manifest, never by a name, and a reset
 * only shows what it would remove until it is given the exact confirmation (docs/engineering-os/isolation.md).
 */
import { v } from "convex/values";

import type { Doc, Id, TableNames } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { writeAudit } from "./lib/audit";
import { HISTORY_TABLES, LIBRARY_TABLES, WORKSPACE_TABLES } from "./lib/engineeringOs/dependents";
import { backendEnvironment, isLiveDeployment } from "./lib/engineeringOs/environment";
import { FIXTURES, FIXTURE_KEYS, FIXTURE_VERSION, HARBORLINE_PERSON, fixtureKeyValidator, type FixtureKey } from "./lib/engineeringOs/fixtures";
import { ACCOUNTING_BRIEF, CHANNEL_SKILL, planChannels } from "./lib/engineeringOs/channelPlan";
import { EXAMPLE_SKILL } from "./lib/engineeringOs/contracts";
import { WORKERS } from "./lib/engineeringOs/director/simulation";
import { TEAMMATE, plantEngagements, plantNamesake } from "./lib/engineeringOs/engagements/example";
import { SEEDED_GRANTS } from "./lib/engineeringOs/registry";
import { GROWTH_ARCHITECT } from "./catalog";
import { userError } from "./lib/errors";
import { OWNER_USER_ID } from "./staffAdmin";

type Entry = { table: string; id: string };
type Person = { userId: string; displayName: string };
/** A query by workspace on a table named at run time, which the generated types cannot follow. */
type ByWorkspace = { withIndex(index: string, range: (q: { eq(field: "workspaceId", value: Id<"workspaces">): unknown }) => unknown): { take(count: number): Promise<{ _id: string }[]> } };

function requireTarget(target: string) {
  const environment = backendEnvironment();
  if (!environment.ok) throw userError(`Refused: Engineering OS is not on for this deployment (${environment.reason}).`, "not_allowed");
  if (target !== environment.deployment) throw userError("Refused: target does not name this deployment.", "not_allowed");
}

async function fixtureRow(ctx: QueryCtx, key: FixtureKey): Promise<Doc<"engineeringOsFixtures"> | null> {
  const rows = await ctx.db
    .query("engineeringOsFixtures")
    .withIndex("by_fixture", (q) => q.eq("fixture", key))
    .take(2);
  if (rows.length > 1) throw userError(`Refused: there is more than one ${key} fixture, so which one is meant is not known.`);
  return rows[0] ?? null;
}

/** More library rows than this in one table and a reset refuses, so it never leaves some behind unsaid. */
const MOST = 1000;

/** Every row in any table that belongs to this workspace. */
async function rowsOf(ctx: QueryCtx, workspaceId: Id<"workspaces">): Promise<Entry[]> {
  const out: Entry[] = [];
  for (const [table, index] of WORKSPACE_TABLES) {
    // The table and its index are a pair from a list a test keeps true (convex/engineeringOs.test.ts).
    const rows = await (ctx.db.query(table) as unknown as ByWorkspace).withIndex(index, (q) => q.eq("workspaceId", workspaceId)).take(LIBRARY_TABLES.has(table) ? MOST : 200);
    for (const row of rows) out.push({ table, id: row._id });
    if (rows.length === MOST) out.push({ table: "over", id: table });
  }
  return out;
}

const same = (a: Entry, b: Entry) => a.table === b.table && a.id === b.id;

/** What is wrong with removing this fixture. Empty means every row is ours and nobody added one. */
async function problemsOf(ctx: QueryCtx, row: Doc<"engineeringOsFixtures">) {
  const problems: string[] = [];
  const workspace = await ctx.db.get(row.workspaceId);
  if (!workspace?.synthetic || workspace.synthetic.fixture !== row.fixture) problems.push("The workspace does not carry this fixture's marker.");
  for (const entry of row.manifest) {
    const id = ctx.db.normalizeId(entry.table as TableNames, entry.id);
    const found = id ? ((await ctx.db.get(id)) as Record<string, unknown> | null) : null;
    if (!found) problems.push(`${entry.table} ${entry.id} is in the manifest but not there.`);
    else if (entry.table !== "workspaces" && entry.table !== "accounts" && entry.table !== "accountMembers" && found.workspaceId !== row.workspaceId) problems.push(`${entry.table} ${entry.id} belongs to another workspace.`);
    else if (entry.table === "workspaces" && entry.id !== row.workspaceId) problems.push("The manifest names another workspace.");
    else if (entry.table === "accountMembers" && found.accountId !== workspace?.accountId) problems.push(`accountMembers ${entry.id} belongs to another account.`);
    else if (entry.table === "accounts" && entry.id !== workspace?.accountId) problems.push("The manifest names another account.");
  }
  const rows = await rowsOf(ctx, row.workspaceId);
  for (const entry of rows) {
    const ours = HISTORY_TABLES.has(entry.table as TableNames) || LIBRARY_TABLES.has(entry.table as TableNames);
    if (!row.manifest.some((known) => same(known, entry)) && !ours) problems.push(`${entry.table} ${entry.id} was added by someone, not by the seed.`);
  }
  if (workspace?.accountId) {
    const accountId = workspace.accountId;
    const shared = await ctx.db.query("workspaces").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(5);
    if (shared.some((other) => other._id !== row.workspaceId)) problems.push("Another workspace uses this fixture's account.");
    const people = await ctx.db.query("accountMembers").withIndex("by_account", (q) => q.eq("accountId", accountId)).take(200);
    for (const person of people) if (!row.manifest.some((known) => same(known, { table: "accountMembers", id: person._id }))) problems.push(`accountMembers ${person._id} was added by someone, not by the seed.`);
  }
  // What people made with the library since. All of it invented, and gone with the example.
  const made = rows.filter((entry) => LIBRARY_TABLES.has(entry.table as TableNames) && !row.manifest.some((known) => same(known, entry)));
  if (rows.some((entry) => entry.table === "over")) problems.push("There are more records than one reset can remove.");
  return { problems, made, kept: rows.filter((entry) => HISTORY_TABLES.has(entry.table as TableNames)) };
}

async function plant(ctx: MutationCtx, key: FixtureKey, people: Person[]) {
  const fixture = FIXTURES[key];
  const now = Date.now();
  const manifest: Entry[] = [];
  const add = async <T extends TableNames>(table: T, id: Id<T>) => {
    manifest.push({ table, id });
    return id;
  };
  // An account of its own, which no billing customer matches, so it shares no credits and the account backfill leaves it alone.
  const accountId = await add("accounts", await ctx.db.insert("accounts", { name: fixture.workspaceName, billingCustomerId: `synthetic:${fixture.slug}`, createdBy: "engineeringOs", createdAt: now }));
  const workspaceId = await add(
    "workspaces",
    await ctx.db.insert("workspaces", { name: fixture.workspaceName, slug: fixture.slug, timezone: "America/New_York", status: "active", createdAt: now, accountId, synthetic: { fixture: key, version: FIXTURE_VERSION } }),
  );
  await add("workspaceSettings", await ctx.db.insert("workspaceSettings", { workspaceId, setupDone: true, themeDefault: "light", weeklyPlan: false, trendPosts: false, crmActingOff: true }));
  const clientId = await add(
    "clients",
    await ctx.db.insert("clients", { workspaceId, type: "business", name: fixture.clientName, normalizedName: fixture.clientName.toLowerCase(), status: "active", createdBy: "engineeringOs", createdAt: now, updatedAt: now }),
  );
  const members: { userId: string; memberId: Id<"members"> }[] = [];
  // Someone invented to share the work with, so two engagements can have two owners whoever seeds this.
  for (const person of key === "meridian" ? [...people, TEAMMATE] : people) {
    // A Member, never an Admin or Owner: nobody in it can connect an account, invite anyone or switch an agent on.
    await add("accountMembers", await ctx.db.insert("accountMembers", { accountId, userId: person.userId, role: "member", displayName: person.displayName, active: true }));
    const memberId = await add("members", await ctx.db.insert("members", { workspaceId, userId: person.userId, role: "member", displayName: person.displayName, active: true }));
    await add("clientAssignments", await ctx.db.insert("clientAssignments", { workspaceId, clientId, memberId, assignedBy: "engineeringOs", assignedAt: now }));
    members.push({ userId: person.userId, memberId });
  }
  const id = await ctx.db.insert("engineeringOsFixtures", { workspaceId, clientId, fixture: key, version: FIXTURE_VERSION, engagement: fixture.engagement, manifest: [], createdAt: now });
  await add("engineeringOsFixtures", id);
  for (const binding of SEEDED_GRANTS) {
    await add("engineeringOsGrants", await ctx.db.insert("engineeringOsGrants", { workspaceId, roleId: binding.roleId, skillSlug: binding.skillSlug, version: binding.version, state: "enabled", changedBy: "engineeringOs", changedAt: now }));
  }
  // What Director may read, and which role each of its pretend workers stands in for.
  for (const source of fixture.sources) await add("engineeringOsSources", await ctx.db.insert("engineeringOsSources", { workspaceId, clientId, fixtureId: id, ...source, revision: 1, createdAt: now }));
  for (const { roleId, contract } of WORKERS) await add("engineeringOsGrants", await ctx.db.insert("engineeringOsGrants", { workspaceId, roleId, skillSlug: contract.slug, version: contract.version, state: "enabled", changedBy: "engineeringOs", changedAt: now }));
  if (key === "meridian") await plantEngagements(ctx, add, { workspaceId, clientId }, { operator: members[0], teammate: members.at(-1)!.memberId }, now);
  else await plantNamesake(ctx, add, workspaceId, FIXTURES.meridian.clientName, members[0], now);
  await plantLibrary(ctx, add, { workspaceId, clientId, fixtureId: id }, people[0].userId, now);
  await ctx.db.patch(id, { manifest });
  return { fixture: key, workspaceId, records: manifest.length };
}

const DAY = 86_400_000;

/** Something to look at in the library: finished work with its result, one older record without a version, and two schedules. */
async function plantLibrary(ctx: MutationCtx, add: <T extends TableNames>(table: T, id: Id<T>) => Promise<Id<T>>, scope: { workspaceId: Id<"workspaces">; clientId: Id<"clients">; fixtureId: Id<"engineeringOsFixtures"> }, operator: string, now: number) {
  const input = ACCOUNTING_BRIEF.input(scope.clientId);
  const past = { ...scope, roleId: GROWTH_ARCHITECT, skillSlug: CHANNEL_SKILL, origin: "seeded" as const, payload: JSON.stringify(input), output: JSON.stringify(planChannels(input)), status: "done" as const, attempt: 1, filing: { state: "none" as const }, requestedBy: operator };
  await add("engineeringOsWork", await ctx.db.insert("engineeringOsWork", { ...past, createdAt: now - 30 * DAY, finishedAt: now - 30 * DAY }));
  await add("engineeringOsWork", await ctx.db.insert("engineeringOsWork", { ...past, version: 1, createdAt: now - 7 * DAY, finishedAt: now - 7 * DAY }));
  for (const [roleId, skillSlug, name] of [
    [GROWTH_ARCHITECT, CHANNEL_SKILL, "Monday channel plan"],
    ["inspector", EXAMPLE_SKILL, "Friday report count"],
  ]) {
    await add("engineeringOsTriggers", await ctx.db.insert("engineeringOsTriggers", { ...scope, roleId, skillSlug, version: 1, name, state: "active", everyDays: 7, nextAt: now + 7 * DAY, enabledBy: operator, lifecycle: { agent: 0, skill: 0 }, changedAt: now }));
  }
}

/** A real person who already works here. The demo never becomes anyone's first or only organization. */
async function personOf(ctx: QueryCtx, userId: string): Promise<Person> {
  const rows = await ctx.db.query("members").withIndex("by_user", (q) => q.eq("userId", userId)).take(50);
  for (const row of rows) {
    if (!row.active) continue;
    const workspace = await ctx.db.get(row.workspaceId);
    if (workspace && !workspace.synthetic) return { userId, displayName: row.displayName };
  }
  throw userError(`Refused: ${userId} does not belong to an ordinary organization here. Sign in to the app once first.`);
}

export const seed = internalMutation({
  args: { target: v.string(), operator: v.string(), reader: v.optional(v.string()) },
  handler: async (ctx, args) => {
    requireTarget(args.target);
    if (args.reader === args.operator) throw userError("Refused: the operator and the reader must be two people.");
    const wanted = [args.operator, ...(args.reader ? [args.reader] : [])];
    const existing = await Promise.all(FIXTURE_KEYS.map((key) => fixtureRow(ctx, key)));
    if (existing.every((row) => row !== null)) {
      const meridian = existing[0]!;
      const members = (await ctx.db.query("members").withIndex("by_workspace", (q) => q.eq("workspaceId", meridian.workspaceId)).take(50)).filter((row) => row.userId !== TEAMMATE.userId);
      const samePeople = members.length === wanted.length && members.every((row) => wanted.includes(row.userId));
      if (existing.some((row) => row!.version !== FIXTURE_VERSION) || !samePeople) throw userError("Refused: these fixtures were seeded for another version or other people. Reset both, then seed again.");
      for (const row of existing) {
        const { problems } = await problemsOf(ctx, row!);
        if (problems.length) throw userError(`Refused: the ${row!.fixture} fixture is not as it was seeded. ${problems[0]}`);
      }
      return { state: "unchanged" as const, fixtures: existing.map((row) => ({ fixture: row!.fixture, workspaceId: row!.workspaceId, records: row!.manifest.length })) };
    }
    if (existing.some((row) => row !== null)) throw userError("Refused: only one of the two fixtures is here. Reset it, then seed again.");
    for (const key of FIXTURE_KEYS) {
      const taken = await ctx.db.query("workspaces").withIndex("by_slug", (q) => q.eq("slug", FIXTURES[key].slug)).first();
      if (taken) throw userError(`Refused: a workspace this did not make already uses the address ${FIXTURES[key].slug}. It was left alone.`);
    }
    const people = await Promise.all(wanted.map((userId) => personOf(ctx, userId)));
    return { state: "seeded" as const, fixtures: await plantBoth(ctx, people) };
  },
});

async function plantBoth(ctx: MutationCtx, people: Person[]) {
  const fixtures = [await plant(ctx, "meridian", people), await plant(ctx, "harborline", [{ userId: HARBORLINE_PERSON, displayName: "Isolation check (fictional)" }])];
  await writeAudit(ctx, { actorType: "system", actorId: "engineeringOs", action: "engineeringOs.seeded", subject: `v${FIXTURE_VERSION}`, count: fixtures.reduce((sum, row) => sum + row.records, 0) });
  return fixtures;
}

const FIRST_LOOK_MS = 72 * 60 * 60 * 1000;

/**
 * Keeps the invented example on the live deployment, so nobody has to run a command there: planted once for the owner,
 * and replaced when a release brings a new version of it. A scheduled job runs it (convex/crons.ts); after the first time
 * it only looks. It removes nothing but a marked example with nothing unexpected in it, by the same rules as `reset`, and
 * does nothing on any other deployment. What went wrong is returned, and the example is left alone.
 */
export const ensureLive = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ state: "elsewhere" | "waiting" | "unchanged" | "planted" } | { state: "refused"; problems: string[] }> => {
    const environment = backendEnvironment();
    if (!environment.ok || !isLiveDeployment(environment.deployment)) return { state: "elsewhere" };
    const existing = (await Promise.all(FIXTURE_KEYS.map((key) => fixtureRow(ctx, key)))).filter((row) => row !== null);
    if (existing.length === FIXTURE_KEYS.length && existing.every((row) => row.version === FIXTURE_VERSION)) return { state: "unchanged" };

    const staff = await ctx.db.query("staff").withIndex("by_user", (q) => q.eq("userId", OWNER_USER_ID)).unique();
    const memberships = await ctx.db.query("members").withIndex("by_user", (q) => q.eq("userId", OWNER_USER_ID)).take(50);
    const ordinary = await Promise.all(memberships.map(async (row) => row.active && !(await ctx.db.get(row.workspaceId))?.synthetic));
    // Not on the team yet, or has not opened the app yet: the next run looks again.
    if (staff?.role !== "platform_admin" || !ordinary.includes(true)) return { state: "waiting" };

    // Everything is looked at before anything goes.
    const checked = await Promise.all(existing.map(async (row) => ({ row, ...(await problemsOf(ctx, row)) })));
    const problems = checked.flatMap((entry) => entry.problems);
    for (const key of FIXTURE_KEYS) {
      const taken = await ctx.db.query("workspaces").withIndex("by_slug", (q) => q.eq("slug", FIXTURES[key].slug)).first();
      if (taken && !existing.some((row) => row.workspaceId === taken._id)) problems.push(`A workspace this did not make already uses the address ${FIXTURES[key].slug}.`);
    }
    if (problems.length) return { state: "refused", problems };
    for (const { row, made } of checked) {
      for (const entry of [...row.manifest, ...made]) await ctx.db.delete(ctx.db.normalizeId(entry.table as TableNames, entry.id)!);
      await writeAudit(ctx, { actorType: "system", actorId: "engineeringOs", action: "engineeringOs.reset", subject: row.fixture, count: row.manifest.length + made.length });
    }

    const [meridian] = await plantBoth(ctx, [await personOf(ctx, OWNER_USER_ID)]);
    // The first look needs no form. It is the same logged grant as any other, and it ends; after that the page asks.
    const now = Date.now();
    const grantId = await ctx.db.insert("staffAccessGrants", { staffUserId: OWNER_USER_ID, workspaceId: meridian.workspaceId, reason: "First look at the example", startsAt: now, expiresAt: now + FIRST_LOOK_MS });
    await writeAudit(ctx, { workspaceId: meridian.workspaceId, actorType: "system", actorId: "engineeringOs", action: "staff.grant_created", subject: grantId, count: 72 });
    return { state: "planted" };
  },
});

export const inspect = internalQuery({
  args: { target: v.string() },
  handler: async (ctx, args) => {
    requireTarget(args.target);
    const fixtures = [];
    for (const key of FIXTURE_KEYS) {
      const row = await fixtureRow(ctx, key);
      if (!row) {
        fixtures.push({ fixture: key, present: false as const });
        continue;
      }
      const { problems, kept, made } = await problemsOf(ctx, row);
      fixtures.push({ fixture: key, present: true as const, workspaceId: row.workspaceId, version: row.version, records: row.manifest.length, addedSince: made.length, reviewed: row.reviewedAt !== undefined, history: kept.length, problems });
    }
    return { deployment: args.target, version: FIXTURE_VERSION, fixtures };
  },
});

export const confirmationFor = (key: FixtureKey, records: number) => `remove ${records} ${key} records`;

/** Shows what would go. With the confirmation it shows, removes exactly that and nothing else. */
export const reset = internalMutation({
  args: { target: v.string(), fixture: fixtureKeyValidator, confirm: v.optional(v.string()) },
  handler: async (ctx, args) => {
    requireTarget(args.target);
    const row = await fixtureRow(ctx, args.fixture);
    if (!row) return { state: "nothing" as const, removed: 0 };
    const { problems, kept, made } = await problemsOf(ctx, row);
    if (problems.length) return { state: "refused" as const, removed: 0, problems };
    const going = [...row.manifest, ...made];
    const confirmation = confirmationFor(args.fixture, going.length);
    if (args.confirm === undefined) return { state: "preview" as const, removed: 0, wouldRemove: going, keeps: kept, confirmation };
    if (args.confirm !== confirmation) return { state: "refused" as const, removed: 0, problems: ["The confirmation is not the one this preview gives."] };
    for (const entry of going) await ctx.db.delete(ctx.db.normalizeId(entry.table as TableNames, entry.id)!);
    await writeAudit(ctx, { actorType: "system", actorId: "engineeringOs", action: "engineeringOs.reset", subject: args.fixture, count: going.length });
    return { state: "removed" as const, removed: going.length, keeps: kept };
  },
});
