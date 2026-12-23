/**
 * @vitest-environment edge-runtime
 *
 * The 14 roles, their versioned skills and who may use them (docs/engineering-os/registry.md). Synthetic records
 * only, and any request to the network fails the test.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import { CATALOG } from "./catalog";
import { ADVISOR_CONTRACTS } from "./lib/engineeringOs/advisorContracts";
import { CHANNEL_SKILL } from "./lib/engineeringOs/channelPlan";
import { EFFECTS, EXAMPLE_SKILL, STARTERS, inputProblem, outputProblem, type SkillContract } from "./lib/engineeringOs/contracts";
import { WORK_SUBJECT, eligibilityOf, mayRunWork, queueWork, type WorkRequest } from "./lib/engineeringOs/eligibility";
import { PLANNED_CONTRACTS } from "./lib/engineeringOs/plannedContracts";
import { REGISTRY, findRole, legacyOnly, registryProblems, roleStatus, type Registry } from "./lib/engineeringOs/registry";
import { NOT_FOUND } from "./lib/errors";
import { skillFor } from "./lib/skills";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const makeTester = () => convexTest(schema, modules);
type Tester = ReturnType<typeof makeTester>;

const LOCAL = "http://127.0.0.1:3210";
const NOW = Date.UTC(2026, 11, 23, 15);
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

/** Every row in every table and every scheduled job, by table. */
const everything = (t: Tester) =>
  t.run(async (ctx) => {
    const out: Record<string, string[]> = {};
    for (const table of Object.keys(schema.tables)) out[table] = (await ctx.db.query(table as TableNames).collect()).map((row) => JSON.stringify(row));
    out.scheduled = (await ctx.db.system.query("_scheduled_functions").collect()).map((row) => row._id as string);
    return out;
  });

/** Dana operates, Rio reads, Sol works elsewhere. */
async function world() {
  const t = makeTester();
  const own: Record<string, Id<"workspaces">> = {};
  for (const name of ["dana", "rio", "sol"]) own[name] = await t.withIdentity(person(name)).mutation(api.workspace.create, { name: `${name} and co` });
  const seeded = await t.mutation(internal.engineeringOsFixtures.seed, { target: LOCAL, operator: "dana", reader: "rio" });
  const [meridian, harborline] = seeded.fixtures.map((row) => row.workspaceId);
  const grantId = await t.run(async (ctx) => {
    await ctx.db.insert("staff", { userId: "dana", role: "platform_admin" });
    await ctx.db.insert("staff", { userId: "rio", role: "service_team" });
    const grant = { workspaceId: meridian, reason: "Registry test", startsAt: NOW, expiresAt: NOW + 4 * 3_600_000 };
    await ctx.db.insert("staffAccessGrants", { ...grant, staffUserId: "rio" });
    return ctx.db.insert("staffAccessGrants", { ...grant, staffUserId: "dana" });
  });
  const fixtures = await t.run((ctx) => ctx.db.query("engineeringOsFixtures").collect());
  const of = (key: string) => fixtures.find((row) => row.fixture === key)!;
  return { t, own, meridian, harborline, grantId, example: of("meridian"), theirs: of("harborline"), dana: t.withIdentity(person("dana")), rio: t.withIdentity(person("rio")), sol: t.withIdentity(person("sol")) };
}
type World = Awaited<ReturnType<typeof world>>;

const counting = (w: World, more: Partial<WorkRequest> = {}): WorkRequest => ({
  workspaceId: w.meridian,
  userId: "dana",
  roleId: "inspector",
  skillSlug: EXAMPLE_SKILL,
  version: 1,
  fixtureId: w.example._id,
  payload: { clientId: w.example.clientId, statuses: ["received", "duplicate"] },
  ...more,
});
const ask = (w: World, more: Partial<WorkRequest> = {}, registry?: Registry) => w.t.run((ctx) => eligibilityOf(ctx, counting(w, more), registry));
const setGrant = (w: World, roleId: string, state: "enabled" | "disabled") =>
  w.t.run(async (ctx) => {
    const row = await ctx.db.query("engineeringOsGrants").withIndex("by_binding", (q) => q.eq("workspaceId", w.meridian).eq("roleId", roleId)).unique();
    await ctx.db.patch(row!._id, { state });
  });

beforeEach(() => {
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

describe("the definitions", () => {
  it("are 14 roles in four groups, three of them catalog agents under their own slugs, two active", () => {
    const names = (group: string) => REGISTRY.roles.filter((role) => role.group === group).map((role) => role.name);
    expect(names("coordination")).toEqual(["Director"]);
    expect(names("growth")).toEqual(["Strategist", "Researcher", "Prospector", "Marketer", "Dealmaker"]);
    expect(names("consulting")).toEqual(["Analyst", "Advisor", "Architect", "Estimator"]);
    expect(names("engineering")).toEqual(["Engineer", "Inspector", "Coordinator", "Monitor"]);
    expect(REGISTRY.roles.filter((role) => role.agentSlug).map((role) => [role.name, role.id])).toEqual([["Strategist", "growth-architect"], ["Marketer", "campaign-execution"], ["Dealmaker", "sales-conversion"]]);
    expect(REGISTRY.roles.filter((role) => roleStatus(REGISTRY, role) === "active").map((role) => role.name)).toEqual(["Strategist", "Dealmaker"]);
  });

  it("leave the catalog's other four planned agents where they are, and count none of them", () => {
    expect(legacyOnly()).toEqual(["activation", "retention", "expansion", "operations-intelligence"].map((slug) => expect.objectContaining({ slug, status: "planned" })));
    expect(CATALOG).toHaveLength(7);
  });

  it("hold together: every id, version, tool, owner and example checks out", () => {
    expect(registryProblems(REGISTRY)).toEqual([]);
  });

  it("read every skill that exists from its own module, with its owner and tools unchanged", async () => {
    const existing = REGISTRY.contracts.filter((row) => row.handler.kind === "run");
    expect(existing.map((row) => row.slug).sort()).toEqual(Object.keys(STARTERS).sort());
    expect(existing).toHaveLength(15);
    for (const row of existing) {
      const built = skillFor(row.slug, false)!;
      expect([row.owner, row.tools, row.version]).toEqual([{ agentSlug: built.agentSlug }, built.tools, built.version]);
      // The function a screen starts it from is really there.
      const [file, name] = STARTERS[row.slug].startedBy.split(":");
      expect(((await modules[`./${file}.ts`]()) as Record<string, unknown>)[name], STARTERS[row.slug].startedBy).toBeTypeOf("function");
    }
  });

  it("give every role that is not built a contract with a shape, examples and no handler", () => {
    for (const role of REGISTRY.roles.filter((row) => roleStatus(REGISTRY, row) === "planned")) {
      const own = [...PLANNED_CONTRACTS, ...ADVISOR_CONTRACTS].filter((row) => ("roleId" in row.owner ? row.owner.roleId : row.owner.agentSlug) === role.id);
      expect(own.length, role.id).toBeGreaterThan(0);
      for (const row of own) expect([row.slug, row.handler.kind, row.examples.refused.length > 0]).toEqual([row.slug, "none", true]);
    }
  });

  it("refuse each contract's bad examples, for the reason given", () => {
    for (const row of REGISTRY.contracts) for (const bad of row.examples.refused) expect(inputProblem(row, bad.input), `${row.slug}: ${bad.why}`).toMatch(bad.problem);
  });

  it("have no way to send, publish, charge or change a permission", () => {
    expect([...EFFECTS]).toEqual(["draft", "record", "proposal", "approvalRequest"]);
    for (const row of REGISTRY.contracts) {
      for (const effect of row.effects) expect(EFFECTS, row.slug).toContain(effect);
      if (row.handler.kind === "none") expect(row.tools, row.slug).toEqual([]);
    }
  });
});

describe("a registry that is not sound", () => {
  const withAliases = (aliases: Record<string, string>): Registry => ({ ...REGISTRY, aliases });
  const contract = REGISTRY.contracts.find((row) => row.slug === "content-draft")!;

  it.each<[string, Registry, RegExp]>([
    ["two roles with one id", { ...REGISTRY, roles: [...REGISTRY.roles, { ...REGISTRY.roles[0], name: "Deputy" }] }, /Role id director is used twice/],
    ["two roles with one name", { ...REGISTRY, roles: [...REGISTRY.roles, { ...REGISTRY.roles[0], id: "deputy" }] }, /Role name director is used twice/],
    ["a second Strategist", { ...REGISTRY, roles: [...REGISTRY.roles, { ...REGISTRY.roles[1], id: "strategist", name: "Planner" }] }, /strategist does not match the agent/],
    ["a role taking a legacy agent's slug", { ...REGISTRY, roles: [...REGISTRY.roles, { ...REGISTRY.roles[0], id: "retention", name: "Saver" }] }, /already another agent's slug/],
    ["an alias that is a real id", withAliases({ director: "advisor" }), /Alias director is also a real id/],
    ["an alias that is a legacy agent", withAliases({ activation: "advisor" }), /Alias activation is also a real id/],
    ["aliases in a circle", withAliases({ one: "two", two: "one" }), /Alias one does not lead to one role \(ambiguous_alias\)/],
    ["an alias to nowhere", withAliases({ one: "nobody" }), /unknown_role/],
    ["a tool nobody registered", { ...REGISTRY, contracts: REGISTRY.contracts.map((row) => (row === contract ? { ...row, tools: ["shell.run" as never] } : row)) }, /not registered: shell\.run/],
    ["an effect nobody defined", { ...REGISTRY, contracts: REGISTRY.contracts.map((row) => (row === contract ? { ...row, effects: ["send" as never] } : row)) }, /effect that does not exist: send/],
    ["a handler for a skill that does not exist", { ...REGISTRY, contracts: REGISTRY.contracts.map((row) => (row === contract ? { ...row, handler: { kind: "run" as const, startedBy: "x:y" } } : row)) }, /does not match its skill module/],
    ["a binding to a missing version", { ...REGISTRY, bindings: [...REGISTRY.bindings, { roleId: "advisor", skillSlug: "content-draft", version: 9, basis: "proposed", tools: [] }] }, /version_unavailable/],
    ["a binding that takes ownership", { ...REGISTRY, bindings: [...REGISTRY.bindings, { roleId: "advisor", skillSlug: "content-draft", version: 1, basis: "owner", tools: [] }] }, /wrong about who owns/],
    ["a binding with a tool the skill lacks", { ...REGISTRY, bindings: [...REGISTRY.bindings, { roleId: "advisor", skillSlug: "content-draft", version: 1, basis: "proposed", tools: ["web.search"] }] }, /does not declare: web\.search/],
  ])("%s is caught", (_, registry, words) => {
    expect(registryProblems(registry).join(" ")).toMatch(words);
  });

  it("still follows the one real alias, and never guesses at a circle", () => {
    expect(findRole(REGISTRY, "sales")).toMatchObject({ ok: true, found: { id: "growth-architect" } });
    // Creator and Marketer are one role, and it is called Marketer.
    expect(findRole(REGISTRY, "creator")).toMatchObject({ ok: true, found: { id: "campaign-execution", name: "Marketer" } });
    expect(findRole(withAliases({ one: "two", two: "one" }), "one")).toEqual({ ok: false, reason: "ambiguous_alias" });
  });
});

describe("what the page is given", () => {
  it("shows an operator 14 roles with versions and reasons, and a reader no reasons", async () => {
    const w = await world();
    const { roles } = await w.dana.query(api.engineeringOs.registry, { workspaceId: w.meridian });
    expect(roles).toHaveLength(14);
    expect(new Set(roles.map((role) => role.name)).size).toBe(14);
    const skills = roles.flatMap((role) => role.skills.map((skill) => ({ role: role.name, ...skill })));
    expect(skills).toHaveLength(REGISTRY.bindings.length);
    expect(skills.filter((row) => row.available).map((row) => [row.role, row.slug])).toEqual([["Director", EXAMPLE_SKILL], ["Strategist", CHANNEL_SKILL], ["Inspector", EXAMPLE_SKILL]]);
    expect(skills.filter((row) => !row.available && row.reason === null)).toEqual([]);
    expect(skills.filter((row) => row.role === "Advisor").map((row) => [row.reason, row.version])).toEqual(Array(6).fill(["planned", 1]));
    // No prompt, tool or grant leaves the server.
    expect(JSON.stringify(roles)).not.toMatch(/"(tools|system|prompt|handler|startedBy|changedBy)"|cr\.save|web\.search/);

    const read = await w.rio.query(api.engineeringOs.registry, { workspaceId: w.meridian });
    expect(read.roles.map((role) => role.name)).toEqual(roles.map((role) => role.name));
    expect(read.roles.flatMap((role) => role.skills.map((skill) => skill.reason)).filter(Boolean)).toEqual([]);
  });

  it("shows nobody else anything: other people, another workspace, an ordinary one, or with the switch off", async () => {
    const w = await world();
    const args = { workspaceId: w.meridian };
    for (const caller of [w.t, w.sol]) expect(await message(caller.query(api.engineeringOs.registry, args))).toBe(NOT_FOUND);
    expect(await message(w.dana.query(api.engineeringOs.registry, { workspaceId: w.harborline }))).toBe(NOT_FOUND);
    expect(await message(w.dana.query(api.engineeringOs.registry, { workspaceId: w.own.dana }))).toBe(NOT_FOUND);
    vi.stubEnv("ENGINEERING_OS", undefined);
    expect(await message(w.dana.query(api.engineeringOs.registry, args))).toBe(NOT_FOUND);
  });

  it("loses nothing to a list limit: hundreds of rows beside ours change no answer", async () => {
    const w = await world();
    const before = await w.dana.query(api.engineeringOs.registry, { workspaceId: w.meridian });
    await w.t.run(async (ctx) => {
      for (let i = 0; i < 300; i += 1) {
        await ctx.db.insert("engineeringOsGrants", { workspaceId: w.meridian, roleId: `a-role-${i}`, skillSlug: `skill-${i}`, version: 1, state: "enabled", changedBy: "x", changedAt: 1 });
        await ctx.db.insert("skills", { slug: `old-${i}`, agentSlug: "old", name: "Old", job: "", promise: "", status: "comingSoon", sort: -1 });
      }
    });
    expect(await w.dana.query(api.engineeringOs.registry, { workspaceId: w.meridian })).toEqual(before);
  });
});

describe("whether one piece of work may run", () => {
  it("says yes only to the harmless examples, and starts, changes and spends nothing by saying it", async () => {
    const w = await world();
    const before = await everything(w.t);
    const answer = await w.dana.query(api.engineeringOs.eligibility, { workspaceId: w.meridian, roleId: "inspector", skillSlug: EXAMPLE_SKILL, version: 1, fixtureId: w.example._id, payload: { clientId: w.example.clientId, statuses: ["received"] } });
    expect(answer).toEqual({ canView: true, canRequest: true, canExecute: true, reason: null, digest: expect.stringMatching(/^[0-9a-f]{64}$/) });
    // Every binding there is, asked for with its own good example.
    const able: string[] = [];
    for (const binding of REGISTRY.bindings) {
      const contract = REGISTRY.contracts.find((row) => row.slug === binding.skillSlug)!;
      const input = contract.examples.input as Record<string, unknown>;
      const said = await ask(w, { roleId: binding.roleId, skillSlug: binding.skillSlug, payload: "clientId" in input ? { ...input, clientId: w.example.clientId } : input });
      expect(said.canRequest, `${binding.roleId} ${binding.skillSlug} ${said.problem ?? ""}`).toBe(true);
      if (said.canExecute) able.push(`${binding.roleId}:${binding.skillSlug}`);
    }
    expect(able.sort()).toEqual([`director:${EXAMPLE_SKILL}`, `growth-architect:${CHANNEL_SKILL}`, `inspector:${EXAMPLE_SKILL}`]);
    expect(await everything(w.t)).toEqual(before);
  });

  it("tells a reader only that they may look", async () => {
    const w = await world();
    const args = { workspaceId: w.meridian, roleId: "inspector", skillSlug: EXAMPLE_SKILL, version: 1, fixtureId: w.example._id, payload: { clientId: w.example.clientId, statuses: [] } };
    expect(await w.rio.query(api.engineeringOs.eligibility, args)).toEqual({ canView: true, canRequest: false, canExecute: false, reason: null });
    expect((await ask(w, { userId: "rio" })).reason).toBe("not_an_operator");
  });

  it.each<[string, Partial<WorkRequest>, string]>([
    ["an unknown role", { roleId: "strategist-2" }, "unknown_role"],
    ["an unknown skill", { skillSlug: "mind-reading" }, "unknown_skill"],
    ["a version that does not exist", { version: 2 }, "version_unavailable"],
    ["a version that is not a version", { version: 0.5 }, "version_unavailable"],
    ["a skill the role has no binding for", { roleId: "advisor" }, "not_bound"],
    ["a payload with the wrong shape", { payload: { statuses: "all" } }, "invalid_payload"],
    ["a payload that asks for more permission", { payload: { statuses: [], tools: ["web.search"] } }, "invalid_payload"],
    ["no payload", { payload: undefined }, "invalid_payload"],
    ["a payload that is far too long", { payload: { statuses: Array(5000).fill("received") } }, "invalid_payload"],
    ["a tool the binding does not list", { tool: "web.search" }, "tool_not_allowed"],
    // Market research belongs to Strategist. Researcher's proposed binding does not carry its tools.
    ["the owner's tool through another role", { roleId: "researcher", skillSlug: "market-intelligence", tool: "mi.save", payload: { projectId: "p" } }, "tool_not_allowed"],
  ])("refuses %s before it could be asked for", async (_, more, reason) => {
    const w = await world();
    const before = await everything(w.t);
    expect(await ask(w, more)).toMatchObject({ canView: true, canRequest: false, canExecute: false, reason });
    expect(await everything(w.t)).toEqual(before);
  });

  it.each<[string, Partial<WorkRequest>, string]>([
    ["a planned role's skill", { roleId: "campaign-execution", skillSlug: "content-draft", payload: PLANNED_CONTRACTS.find((row) => row.slug === "content-draft")!.examples.input }, "planned"],
    ["a proposed binding", { roleId: "researcher", skillSlug: "market-intelligence", payload: { projectId: "p" } }, "proposed_only"],
    ["Strategist's own skill where the agent is off", { roleId: "growth-architect", skillSlug: "offer-intelligence", payload: {} }, "agent_off"],
  ])("may be asked for but not run: %s", async (_, more, reason) => {
    const w = await world();
    const payload = { ...(more.payload as object), ...("clientId" in (more.payload as object) ? { clientId: w.example.clientId } : {}) };
    expect(await ask(w, { ...more, payload })).toMatchObject({ canRequest: true, canExecute: false, reason });
  });

  it("a stored row cannot make a proposed or planned skill runnable, or stand in for a missing one twice over", async () => {
    const w = await world();
    const row = { workspaceId: w.meridian, version: 1, state: "enabled" as const, changedBy: "x", changedAt: 1 };
    await w.t.run(async (ctx) => {
      for (const [roleId, skillSlug] of [["researcher", "market-intelligence"], ["advisor", "solve-break-even"], ["inspector", EXAMPLE_SKILL]]) await ctx.db.insert("engineeringOsGrants", { ...row, roleId, skillSlug });
    });
    expect((await ask(w, { roleId: "researcher", skillSlug: "market-intelligence", payload: { projectId: "p" } })).reason).toBe("proposed_only");
    expect((await ask(w, { roleId: "advisor", skillSlug: "solve-break-even", payload: { ...(ADVISOR_CONTRACTS[2].examples.input as object), clientId: w.example.clientId } })).reason).toBe("planned");
    // Two rows for one binding do not agree on anything.
    expect((await ask(w)).reason).toBe("grant_missing");
  });

  it("an agent that is on, within its cap, still never runs in a synthetic workspace, and a spent cap says so", async () => {
    const w = await world();
    const strategist = { roleId: "growth-architect", skillSlug: "offer-intelligence", payload: {} };
    await w.t.run(async (ctx) => {
      const agent = await ctx.db.query("agents").withIndex("by_slug", (q) => q.eq("slug", "growth-architect")).unique();
      await ctx.db.insert("workspaceAgents", { workspaceId: w.meridian, agentId: agent!._id, state: "on", updatedAt: 1, updatedBy: "x" });
    });
    expect((await ask(w, strategist)).reason).toBe("synthetic_workspace");
    expect((await ask(w, { ...strategist, roleId: "sales" })).reason).toBe("synthetic_workspace");
    await w.t.run((ctx) => ctx.db.insert("capCounters", { workspaceId: w.meridian, agentSlug: "growth-architect", skillSlug: "offer-intelligence", day: "2026-12-23", costCents: 100_000 }));
    expect((await ask(w, strategist)).reason).toBe("day_cap_reached");
  });

  it("a real skill shared with another role still never runs in a synthetic workspace", async () => {
    const w = await world();
    const offer = REGISTRY.contracts.find((row) => row.slug === "offer-intelligence")!;
    const shared: Registry = { ...REGISTRY, bindings: [...REGISTRY.bindings, { roleId: "advisor", skillSlug: offer.slug, version: 1, basis: "shared", tools: offer.tools }] };
    const request = { roleId: "advisor", skillSlug: offer.slug, payload: {} };
    expect((await ask(w, request, shared)).reason).toBe("grant_missing");
    await w.t.run((ctx) => ctx.db.insert("engineeringOsGrants", { workspaceId: w.meridian, roleId: "advisor", skillSlug: offer.slug, version: 1, state: "enabled", changedBy: "x", changedAt: 1 }));
    expect((await ask(w, request, shared)).reason).toBe("synthetic_workspace");
    // Fewer tools than the skill needs is not enough, and the owner's are not borrowed.
    const fewer: Registry = { ...shared, bindings: shared.bindings.map((row) => (row.roleId === "advisor" && row.skillSlug === offer.slug ? { ...row, tools: offer.tools.slice(1) } : row)) };
    expect((await ask(w, request, fewer)).reason).toBe("tools_not_granted");
  });

  it("switching off one role's use of a shared skill leaves the other's alone, and its owner too", async () => {
    const w = await world();
    await setGrant(w, "director", "disabled");
    expect((await ask(w, { roleId: "director" })).reason).toBe("grant_disabled");
    expect((await ask(w)).canExecute).toBe(true);
    await setGrant(w, "director", "enabled");
    await setGrant(w, "inspector", "disabled");
    expect((await ask(w, { roleId: "director" })).canExecute).toBe(true);
    expect((await ask(w)).reason).toBe("grant_disabled");
    expect(REGISTRY.contracts.find((row) => row.slug === EXAMPLE_SKILL)!.owner).toEqual({ roleId: "inspector" });
  });

  it("never crosses to another workspace or client, whatever ids are copied", async () => {
    const w = await world();
    // Their example through our workspace, our example through theirs, and their client in our payload.
    expect(await ask(w, { fixtureId: w.theirs._id })).toEqual({ canView: false, canRequest: false, canExecute: false, reason: "record_not_here" });
    expect(await ask(w, { workspaceId: w.harborline, fixtureId: w.theirs._id })).toMatchObject({ canView: false, reason: "not_a_member" });
    expect((await ask(w, { payload: { clientId: w.theirs.clientId, statuses: [] } })).reason).toBe("client_mismatch");
    const args = { roleId: "inspector", skillSlug: EXAMPLE_SKILL, version: 1, payload: {} };
    expect(await message(w.dana.query(api.engineeringOs.eligibility, { ...args, workspaceId: w.meridian, fixtureId: w.theirs._id }))).toBe(NOT_FOUND);
    expect(await message(w.dana.query(api.engineeringOs.eligibility, { ...args, workspaceId: w.harborline, fixtureId: w.theirs._id }))).toBe(NOT_FOUND);
    // The two workspaces' grants are their own.
    await w.t.run(async (ctx) => {
      for (const row of await ctx.db.query("engineeringOsGrants").withIndex("by_binding", (q) => q.eq("workspaceId", w.harborline)).collect()) await ctx.db.patch(row._id, { state: "disabled" });
    });
    expect((await ask(w)).canExecute).toBe(true);
  });

  it("stops for a revoked person, the switch, a pause and a halt", async () => {
    const w = await world();
    await w.t.run((ctx) => ctx.db.insert("workspaceControls", { workspaceId: w.meridian, agentsPaused: true }));
    expect(await ask(w)).toMatchObject({ canRequest: true, canExecute: false, reason: "agents_paused" });
    await w.t.run(async (ctx) => ctx.db.patch((await ctx.db.query("workspaceControls").first())!._id, { agentsPaused: false }));
    await w.dana.mutation(api.platform.setHalt, { halted: true });
    expect((await ask(w)).reason).toBe("platform_halted");
    await w.dana.mutation(api.platform.setHalt, { halted: false });
    await w.t.run((ctx) => ctx.db.patch(w.grantId, { revokedAt: NOW }));
    expect(await ask(w)).toEqual({ canView: false, canRequest: false, canExecute: false, reason: "no_open_grant" });
    vi.stubEnv("ENGINEERING_OS", "false");
    expect(await ask(w)).toMatchObject({ canView: false, reason: "flag_invalid" });
  });
});

describe("approval of exact work, and trying again", () => {
  /** The example, changed so a person approves each exact input first, at two versions. Built for these tests only. */
  const twoVersions: Registry = (() => {
    const example = REGISTRY.contracts.find((row) => row.slug === EXAMPLE_SKILL)!;
    const versions = [1, 2].map((version): SkillContract => ({ ...example, version, approval: "beforeRun" }));
    const binding = REGISTRY.bindings.find((row) => row.skillSlug === EXAMPLE_SKILL && row.roleId === "inspector")!;
    return { ...REGISTRY, contracts: versions, bindings: [1, 2].map((version) => ({ ...binding, version })) };
  })();

  async function ready() {
    const w = await world();
    await w.t.run((ctx) => ctx.db.insert("engineeringOsGrants", { workspaceId: w.meridian, roleId: "inspector", skillSlug: EXAMPLE_SKILL, version: 2, state: "enabled", changedBy: "x", changedAt: 1 }));
    const { digest } = await ask(w, {}, twoVersions);
    const decide = (status: "approved" | "declined" | "waiting", at = NOW, more = {}) =>
      w.t.run((ctx) => ctx.db.insert("approvals", { workspaceId: w.meridian, clientId: w.example.clientId, kind: "task", subjectTable: WORK_SUBJECT, subjectId: digest!, summary: "Count the example", status, requestedBy: "dana", requestedAt: at, ...more }));
    return { w, digest: digest!, decide };
  }

  it("needs an approval of this very work: another version, payload, role or client has none", async () => {
    const { w, digest, decide } = await ready();
    expect((await ask(w, {}, twoVersions)).reason).toBe("approval_missing");
    await decide("waiting");
    expect((await ask(w, {}, twoVersions)).reason).toBe("approval_missing");
    await decide("approved", NOW + 1);
    expect(await ask(w, {}, twoVersions)).toMatchObject({ canExecute: true, digest });
    // The same words in another order are the same work.
    expect((await ask(w, { payload: { statuses: ["received", "duplicate"], clientId: w.example.clientId } }, twoVersions)).digest).toBe(digest);
    for (const changed of [{ version: 2 }, { payload: { clientId: w.example.clientId, statuses: ["received"] } }]) {
      const said = await ask(w, changed, twoVersions);
      expect(said.reason).toBe("approval_missing");
      expect(said.digest).not.toBe(digest);
    }
    // A later "no" counts over an earlier "yes".
    await decide("declined", NOW + 2);
    expect((await ask(w, {}, twoVersions)).reason).toBe("approval_missing");
  });

  it("an approval that was used, or is about another client, does not count", async () => {
    const { w, decide } = await ready();
    const used = await w.t.run((ctx) => ctx.db.insert("agentRuns", { workspaceId: w.meridian, agentSlug: "x", skillSlug: "x", status: "completed", startedBy: "x", inputRef: "x", startedAt: 1, costCents: 0, inputTokens: 0, outputTokens: 0 }));
    await decide("approved", NOW, { usedByRun: used });
    expect((await ask(w, {}, twoVersions)).reason).toBe("approval_missing");
    await decide("approved", NOW + 1, { clientId: w.theirs.clientId });
    expect((await ask(w, {}, twoVersions)).reason).toBe("approval_missing");
  });

  it("queued work keeps its version, and is checked again before every try", async () => {
    const { w, decide } = await ready();
    await decide("approved");
    const payload = counting(w).payload;
    const queued = await w.t.run((ctx) => queueWork(ctx, counting(w), twoVersions));
    if (!queued.ok) throw new Error(queued.reason);
    const retry = (ticket = queued.ticket, sent: unknown = payload, registry = twoVersions) => w.t.run((ctx) => mayRunWork(ctx, ticket, sent, registry));
    expect(queued.ticket.version).toBe(1);
    expect(await retry()).toEqual({ run: true });
    // Moving it to version 2, or changing what it was given, is other work.
    expect(await retry({ ...queued.ticket, version: 2 })).toEqual({ run: false, reason: "work_changed" });
    expect(await retry(queued.ticket, { ...(payload as object), statuses: [] })).toEqual({ run: false, reason: "work_changed" });
    // Version 1 is taken away: it stops. It does not carry on under version 2.
    expect(await retry(queued.ticket, payload, { ...twoVersions, contracts: twoVersions.contracts.slice(1) })).toEqual({ run: false, reason: "version_unavailable" });
    const before = await everything(w.t);
    await setGrantFor(w, 1, "disabled");
    expect(await retry()).toEqual({ run: false, reason: "grant_disabled" });
    await setGrantFor(w, 1, "enabled");
    expect(await everything(w.t)).toEqual(before);
    await w.t.run((ctx) => ctx.db.patch(w.grantId, { revokedAt: NOW }));
    expect(await retry()).toEqual({ run: false, reason: "no_open_grant" });
    expect(await w.t.run((ctx) => queueWork(ctx, counting(w), twoVersions))).toEqual({ ok: false, reason: "no_open_grant" });
  });

  const setGrantFor = (w: World, version: number, state: "enabled" | "disabled") =>
    w.t.run(async (ctx) => {
      const row = await ctx.db.query("engineeringOsGrants").withIndex("by_binding", (q) => q.eq("workspaceId", w.meridian).eq("roleId", "inspector").eq("skillSlug", EXAMPLE_SKILL).eq("version", version)).unique();
      await ctx.db.patch(row!._id, { state });
    });
});

describe("Advisor, reserved", () => {
  const named = (slug: string) => ADVISOR_CONTRACTS.find((row) => row.slug === slug)!;

  it("has six skills. None can run, none has a tool, and only one may even ask for a delivery", async () => {
    const w = await world();
    expect(ADVISOR_CONTRACTS.map((row) => row.slug)).toEqual(["extract-assumptions", "compare-scenarios", "solve-break-even", "explain-changes", "prepare-assessment", "request-delivery-approval"]);
    for (const row of ADVISOR_CONTRACTS) {
      expect([row.handler.kind, row.tools]).toEqual(["none", []]);
      expect(await ask(w, { roleId: "advisor", skillSlug: row.slug, payload: { ...(row.examples.input as object), clientId: w.example.clientId } })).toMatchObject({ canRequest: true, canExecute: false, reason: "planned" });
      expect((await ask(w, { roleId: "advisor", skillSlug: row.slug, payload: { ...(row.examples.input as object), clientId: w.theirs.clientId } })).reason).toBe("client_mismatch");
    }
    expect(ADVISOR_CONTRACTS.filter((row) => row.effects.includes("approvalRequest")).map((row) => row.slug)).toEqual(["request-delivery-approval"]);
  });

  it("keeps a missing margin missing and a zero a zero", () => {
    const breakEven = named("solve-break-even");
    const input = breakEven.examples.input as Record<string, unknown>;
    // Both are fair questions, and different ones.
    for (const unitContributionCents of [null, 0]) expect(inputProblem(breakEven, { ...input, unitContributionCents })).toBeNull();
    const without: Record<string, unknown> = { ...input };
    delete without.unitContributionCents;
    expect(inputProblem(breakEven, without)).toMatch(/unitContributionCents is missing/);
    expect(outputProblem(breakEven, { result: "insufficientData", missing: [] })).toMatch(/what is missing/);
    expect(outputProblem(breakEven, { result: "solved", additionalWins: Infinity, conversionChange: null, basis: "estimated", formula: "" })).not.toBeNull();

    const compare = named("compare-scenarios");
    const output = structuredClone(compare.examples.output) as { missing: string[]; rows: { cash: { cents: number | null; basis: string } }[] };
    expect(outputProblem(compare, { ...output, missing: [] })).toMatch(/what is missing/);
    output.rows[0].cash = { cents: 3_640_000, basis: "realized" };
    expect(outputProblem(compare, output)).toMatch(/Only a measurement is realized/);
  });

  it("never lets a model confirm a fact, or a private figure into the client's copy", () => {
    const extract = named("extract-assumptions");
    const output = structuredClone(extract.examples.output) as { facts: { state: string; value: unknown }[] };
    output.facts[0].state = "confirmed";
    expect(outputProblem(extract, output)).toMatch(/Only a person confirms/);
    const assess = named("prepare-assessment");
    const input = assess.examples.input as { projection: object };
    for (const field of ["privateMargin", "internalNotes", "transcriptExcerpt"]) expect(inputProblem(assess, { ...input, projection: { ...input.projection, [field]: "x" } })).toMatch(`${field} is not part`);
  });
});

describe("the ordinary product beside the registry", () => {
  it("writes nothing to the shared agent and skill tables: seven agents, the same skills, no new switches", async () => {
    const t = makeTester();
    const owner = t.withIdentity(person("dana"));
    const workspaceId = await owner.mutation(api.workspace.create, { name: "Dana and co" });
    await t.withIdentity(person("rio")).mutation(api.workspace.create, { name: "Rio and co" });
    await owner.mutation(api.workspace.setAgentState, { workspaceId, slug: "growth-architect", state: "on" });
    const shared = async () => {
      const { agents, skills, departments, workspaceAgents } = await everything(t);
      return { agents, skills, departments, workspaceAgents };
    };
    const before = await shared();
    const rail = await owner.query(api.workspace.shell, { workspaceId });
    expect([before.agents.length, before.skills.length, before.departments.length]).toEqual([7, 13, 4]);

    await t.mutation(internal.engineeringOsFixtures.seed, { target: LOCAL, operator: "dana", reader: "rio" });
    await t.mutation(internal.engineeringOsFixtures.seed, { target: LOCAL, operator: "dana", reader: "rio" });
    await t.mutation(internal.seed.agents, {});
    // Same ids, states and firstOnAt; the synthetic workspaces have no agent switched on, or even linked.
    expect(await shared()).toEqual(before);
    expect(await owner.query(api.workspace.shell, { workspaceId })).toEqual(rail);
    expect(rail.agents.map((agent) => agent.name)).toEqual(CATALOG.map((agent) => agent.name));
  });

  it("seeds three grants a workspace however often, and however many at once", async () => {
    const t = makeTester();
    for (const name of ["dana", "rio"]) await t.withIdentity(person(name)).mutation(api.workspace.create, { name });
    const seed = () => t.mutation(internal.engineeringOsFixtures.seed, { target: LOCAL, operator: "dana", reader: "rio" });
    const states = (await Promise.all([seed(), seed(), seed()])).map((row) => row.state);
    expect(states.sort()).toEqual(["seeded", "unchanged", "unchanged"]);
    const grants = await t.run((ctx) => ctx.db.query("engineeringOsGrants").collect());
    expect(grants.map((row) => `${row.roleId}:${row.skillSlug}@${row.version}:${row.state}`).sort()).toEqual([...Array(2).fill(`director:${EXAMPLE_SKILL}@1:enabled`), ...Array(2).fill(`growth-architect:${CHANNEL_SKILL}@1:enabled`), ...Array(2).fill(`inspector:${EXAMPLE_SKILL}@1:enabled`)]);
  });

  it("pins a new run to its skill's version, and stops it if that version is gone", async () => {
    vi.stubEnv("ALLOW_DEV_SKILLS", "true");
    const t = makeTester();
    const owner = t.withIdentity(person("dana"));
    const workspaceId = await owner.mutation(api.workspace.create, { name: "Dana and co" });
    await owner.mutation(api.workspace.setAgentState, { workspaceId, slug: "growth-architect", state: "on" });
    const start = () => owner.mutation(api.runs.start, { workspaceId, agentSlug: "growth-architect", skillSlug: "test-echo" });
    const runId = await start();
    const read = (id: Id<"agentRuns">) => t.run((ctx) => ctx.db.get(id));
    expect((await read(runId))?.skillVersion).toBe(1);
    // Started on a version the code no longer has.
    await t.run((ctx) => ctx.db.patch(runId, { skillVersion: 7 }));
    expect(await t.mutation(internal.runs.prepare, { runId })).toEqual({ done: true });
    expect(await read(runId)).toMatchObject({ status: "failed", skillVersion: 7 });
    const steps = await t.run((ctx) => ctx.db.query("runSteps").collect());
    expect(steps.map((row) => row.resultCode)).toEqual(["skill_version_changed"]);

    // A run from before versions has none. It is not given one, still opens, and still goes on.
    const old = await start();
    await t.run((ctx) => ctx.db.patch(old, { skillVersion: undefined }));
    expect((await t.mutation(internal.runs.prepare, { runId: old })).done).toBe(false);
    expect((await read(old))?.skillVersion).toBeUndefined();
    expect((await owner.query(api.runs.get, { workspaceId, runId: old })).skillSlug).toBe("test-echo");
  });

  it("opens rows from before departments, statuses and versions existed", async () => {
    const t = makeTester();
    const owner = t.withIdentity(person("dana"));
    const { workspaceId, agentId, runId } = await t.run(async (ctx) => {
      const workspaceId = await ctx.db.insert("workspaces", { name: "Old", slug: "old", timezone: "UTC", status: "active", createdAt: 1 });
      await ctx.db.insert("members", { workspaceId, userId: "dana", role: "owner", displayName: "Dana", active: true });
      // The first shape of an agent row, under its old slug, switched on long ago.
      const agentId = await ctx.db.insert("agents", { slug: "sales", name: "Sales", area: "sales", stage: "foundation", job: "", promise: "", sort: 0 });
      await ctx.db.insert("workspaceAgents", { workspaceId, agentId, state: "on", updatedAt: 5, updatedBy: "dana", firstOnAt: 5 });
      const runId = await ctx.db.insert("agentRuns", { workspaceId, agentSlug: "growth-architect", skillSlug: "market-intelligence", status: "completed", startedBy: "dana", inputRef: "x", startedAt: 5, costCents: 82, inputTokens: 1, outputTokens: 1 });
      return { workspaceId, agentId, runId };
    });
    await t.mutation(internal.seed.agents, {});
    const [agent, link] = await t.run(async (ctx) => [await ctx.db.get(agentId), await ctx.db.query("workspaceAgents").first()] as const);
    expect(agent).toMatchObject({ slug: "growth-architect", name: "Strategist", status: "live" });
    expect(link).toMatchObject({ agentId, state: "on", firstOnAt: 5 });
    expect(await owner.query(api.runs.get, { workspaceId, runId })).toMatchObject({ skillSlug: "market-intelligence", status: "completed" });
    expect(await t.run((ctx) => ctx.db.get(runId))).not.toHaveProperty("skillVersion");
  });
});
