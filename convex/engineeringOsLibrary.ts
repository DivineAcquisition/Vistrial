/**
 * The Agents and Skills library of Engineering OS (docs/engineering-os/agent-lifecycle.md): what there is, where it
 * stands, and the requests that change it. Synthetic workspaces in development only. Each function checks access for
 * itself, by the permission it needs; every refusal reads "Not found."
 */
import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { enqueue } from "./engineeringOsWork";
import { hasSecondFactor } from "./lib/access";
import { lifecycleKind, lifecycleState, skillKey, type LifecycleState } from "./lib/agentLifecycle";
import { workspaceMutation, workspaceQuery, type MemberAccess } from "./lib/builders";
import { engineeringOsDecision, type EngineeringOsAction } from "./lib/engineeringOs/access";
import type { SkillContract } from "./lib/engineeringOs/contracts";
import { bindingFor, standingOf } from "./lib/engineeringOs/eligibility";
import { NEXT, actionFor, changeState as change, consumersOf, grantsOf, nameOf, ownerOf, previewChange, reviewRestored, stateOf, subjectOf, testStatus, triggersOf, type Subject } from "./lib/engineeringOs/lifecycle";
import { REGISTRY, findContract, findRole, isTestDouble, legacyOnly, roleStatus, type RoleDefinition } from "./lib/engineeringOs/registry";
import { NEVER_MOVED, applyTransfer, cancelTransfer, commitTransfer, compareTransfer, exampleInput, proposalBlockers, reversalBlockers, reverseTransfer, revokeUse, staleness, startTransfer } from "./lib/engineeringOs/transfers";
import { notFound, userError } from "./lib/errors";

type Ctx = (QueryCtx | MutationCtx) & MemberAccess;

/** The workspace's one example and what the caller may do, or "Not found." It is what ties every record here to a client the caller may see. */
async function enter(ctx: Ctx, action: EngineeringOsAction) {
  if (!hasSecondFactor(ctx.identity)) notFound();
  const fixture = await ctx.db.query("engineeringOsFixtures").withIndex("by_workspace", (q) => q.eq("workspaceId", ctx.workspaceId)).first();
  if (!fixture) notFound();
  const decision = await engineeringOsDecision(ctx, { workspaceId: ctx.workspaceId, userId: ctx.identity.subject, action, fixtureId: fixture._id });
  if (!decision.ok) notFound();
  return { fixture, operator: decision.operator, accessEndsAt: decision.grant.expiresAt };
}

const operationOf = (ctx: Ctx, operationId: string) => ({ workspaceId: ctx.workspaceId, actor: ctx.identity.subject, operationId });

function subject(kind: "agent" | "skill", key: string): Subject {
  return subjectOf(kind, key) ?? notFound();
}

/** People's names for user ids, as this workspace knows them. */
async function person(ctx: Ctx, userId: string) {
  if (userId === "engineeringOs") return "Vistrial";
  const row = await ctx.db.query("members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", ctx.workspaceId).eq("userId", userId)).unique();
  return row?.displayName ?? "A former member";
}

async function eventView(ctx: Ctx, row: Doc<"engineeringOsEvents">) {
  return { id: row._id, at: row.at, by: await person(ctx, row.actor), action: row.action, summary: row.summary, reason: row.reason };
}

async function events(ctx: Ctx, about: (row: Doc<"engineeringOsEvents">) => boolean) {
  const rows = await ctx.db.query("engineeringOsEvents").withIndex("by_workspace", (q) => q.eq("workspaceId", ctx.workspaceId)).order("desc").collect();
  return Promise.all(rows.filter(about).slice(0, 50).map((row) => eventView(ctx, row)));
}

/** A piece of work, without what it was given or made. Its result is opened on its own (`output`). `client` is the name of whose it is. */
const workView = (row: Doc<"engineeringOsWork">, operator: boolean, client: string) => ({
  id: row._id,
  client,
  agentId: row.roleId,
  agent: nameOf(row.roleId),
  skill: REGISTRY.contracts.find((contract) => contract.slug === row.skillSlug)?.name ?? row.skillSlug,
  /** Null when it was never recorded. It is not guessed. */
  version: row.version ?? null,
  origin: row.origin,
  status: row.status,
  reason: operator ? (row.reason ?? null) : null,
  keptAsHistory: row.keptAsHistory === true,
  filing: row.filing.state,
  hasOutput: row.output !== undefined,
  at: row.finishedAt ?? row.createdAt,
});

/** Every record here belongs to the workspace's one client, whom `enter` has checked the caller may see. */
const clientName = async (ctx: Ctx, clientId: Id<"clients">) => (await ctx.db.get(clientId))?.name ?? "A former client";

const everyone = (): readonly RoleDefinition[] => [...REGISTRY.roles, ...REGISTRY.testDoubles];

/** Whether this agent could run this version here at this moment, leaving aside who asks. */
async function runsNow(ctx: Ctx, role: RoleDefinition, contract: SkillContract) {
  const binding = await bindingFor(ctx, ctx.workspaceId, REGISTRY, role.id, contract);
  return binding !== null && (await standingOf(ctx, ctx.workspaceId, role, binding, contract)) === null;
}

async function agentRow(ctx: Ctx, role: RoleDefinition) {
  const standing = await stateOf(ctx, ctx.workspaceId, subject("agent", role.id));
  const last = await ctx.db.query("engineeringOsWork").withIndex("by_role", (q) => q.eq("workspaceId", ctx.workspaceId).eq("roleId", role.id)).order("desc").first();
  const triggers = await triggersOf(ctx, ctx.workspaceId, subject("agent", role.id));
  const grants = (await grantsOf(ctx, ctx.workspaceId, role.id)).filter((row) => row.state === "enabled");
  let runnable = 0;
  for (const grant of grants) {
    const contract = findContract(REGISTRY, grant.skillSlug, grant.version);
    if (contract.ok && (await runsNow(ctx, role, contract.found))) runnable += 1;
  }
  let owned = 0;
  for (const contract of REGISTRY.contracts) if ((await ownerOf(ctx, ctx.workspaceId, contract)).roleId === role.id) owned += 1;
  let shared = 0;
  for (const grant of grants) {
    const contract = findContract(REGISTRY, grant.skillSlug, grant.version);
    if (contract.ok && (await ownerOf(ctx, ctx.workspaceId, contract.found)).roleId !== role.id) shared += 1;
  }
  const double = isTestDouble(REGISTRY, role.id);
  return {
    id: role.id,
    name: role.name,
    job: role.job,
    group: role.group,
    double,
    state: standing.state,
    reviewPending: standing.reviewPending,
    /** product: runs in ordinary organizations. example: only an example, only here. none: nothing of its own runs. */
    readiness: roleStatus(REGISTRY, role) === "active" ? ("product" as const) : runnable ? ("example" as const) : ("none" as const),
    runnable,
    owned,
    shared,
    lastRun: last ? { at: last.finishedAt ?? last.createdAt, status: last.status } : null,
    triggers: triggers.filter((row) => row.state === "active").length,
  };
}

async function skillRow(ctx: Ctx, contract: SkillContract) {
  const standing = await stateOf(ctx, ctx.workspaceId, subject("skill", skillKey(contract.slug, contract.version)));
  const owner = await ownerOf(ctx, ctx.workspaceId, contract);
  const last = await ctx.db.query("engineeringOsWork").withIndex("by_skill", (q) => q.eq("workspaceId", ctx.workspaceId).eq("skillSlug", contract.slug)).order("desc").first();
  return {
    key: skillKey(contract.slug, contract.version),
    slug: contract.slug,
    name: contract.name,
    version: contract.version,
    state: standing.state,
    reviewPending: standing.reviewPending,
    owner: { id: owner.roleId, name: nameOf(owner.roleId) },
    consumers: (await consumersOf(ctx, ctx.workspaceId, contract)).filter((row) => row.on && !row.owner).map((row) => row.name),
    tools: contract.tools.length,
    approval: contract.approval,
    tests: testStatus(contract),
    example: contract.exampleOnly === true,
    /** product: real agent work, which this workspace always refuses. */
    handler: contract.handler.kind === "run" ? ("product" as const) : contract.handler.kind === "code" ? ("example" as const) : ("none" as const),
    lastRun: last ? { at: last.finishedAt ?? last.createdAt, status: last.status } : null,
  };
}

export const library = workspaceQuery({
  args: {},
  handler: async (ctx) => {
    const access = await enter(ctx, "read");
    const agents = [];
    for (const role of everyone()) agents.push(await agentRow(ctx, role));
    const skills = [];
    for (const contract of REGISTRY.contracts) skills.push(await skillRow(ctx, contract));
    const transfers = await ctx.db.query("engineeringOsTransfers").withIndex("by_workspace", (q) => q.eq("workspaceId", ctx.workspaceId)).order("desc").take(20);
    return {
      operator: access.operator && ctx.role !== "viewer",
      accessEndsAt: access.accessEndsAt,
      agents,
      skills,
      /** Agents of the product's own list that are not among the 14. Listed so they are not forgotten; nothing here changes them. */
      legacy: legacyOnly().map((row) => ({ id: row.slug, name: row.name })),
      transfers: transfers.map((row) => ({ id: row._id, intent: row.intent, status: row.status, skill: nameOfSkill(row), source: nameOf(row.sourceRoleId), target: nameOf(row.targetRoleId), at: row.changedAt })),
    };
  },
});

const nameOfSkill = (row: { skillSlug: string; version: number }) => `${REGISTRY.contracts.find((contract) => contract.slug === row.skillSlug)?.name ?? row.skillSlug}, version ${row.version}`;

/** Each state it could move to, with what is in the way. For an operator only. */
async function moves(ctx: Ctx, what: Subject, state: LifecycleState) {
  return Promise.all(NEXT[state].map(async (to) => ({ to, blockers: (await previewChange(ctx, ctx.workspaceId, what, to)).blockers })));
}

export const agent = workspaceQuery({
  args: { roleId: v.string() },
  handler: async (ctx, args) => {
    const access = await enter(ctx, "read");
    const what = subject("agent", args.roleId);
    if (what.kind !== "agent") notFound();
    const operator = access.operator && ctx.role !== "viewer";
    const standing = await stateOf(ctx, ctx.workspaceId, what);
    const row = await agentRow(ctx, what.role);
    const work = await ctx.db.query("engineeringOsWork").withIndex("by_role", (q) => q.eq("workspaceId", ctx.workspaceId).eq("roleId", what.key)).order("desc").take(50);
    const skills = [];
    for (const contract of REGISTRY.contracts) {
      const owner = await ownerOf(ctx, ctx.workspaceId, contract);
      const use = (await consumersOf(ctx, ctx.workspaceId, contract)).find((item) => item.roleId === what.key);
      const proposed = REGISTRY.bindings.some((item) => item.roleId === what.key && item.skillSlug === contract.slug && item.version === contract.version && item.basis === "proposed");
      if (owner.roleId !== what.key && !use && !proposed) continue;
      skills.push({
        key: skillKey(contract.slug, contract.version),
        slug: contract.slug,
        name: contract.name,
        version: contract.version,
        owns: owner.roleId === what.key,
        owner: nameOf(owner.roleId),
        use: use ? (use.on ? ("on" as const) : ("off" as const)) : proposed ? ("proposed" as const) : contract.handler.kind === "none" ? ("notBuilt" as const) : ("product" as const),
        tools: contract.tools.length,
        approval: contract.approval,
        /** There is an example of it, and nothing about the agent or the skill stops it now. */
        runnable: Boolean(use?.on) && exampleInput(contract, access.fixture.clientId) !== null && (await runsNow(ctx, what.role, contract)),
      });
    }
    const triggers = await triggersOf(ctx, ctx.workspaceId, what);
    const client = await clientName(ctx, access.fixture.clientId);
    return {
      ...row,
      operator,
      needs: what.role.needs,
      handsBack: what.role.handsBack,
      /** The phase that builds it, for one with nothing of its own to run. */
      /** It plans and runs simulations here (convex/engineeringOsDirector.ts). That makes nothing of it real. */
      simulates: what.key === "director",
      plannedFor: row.readiness === "product" || row.double ? null : what.role.phase,
      /** Its own pages in the product, when it has them. */
      home: row.readiness === "product" ? (what.role.agentSlug ?? null) : null,
      limits: what.role.limits,
      revision: standing.revision,
      guidance: standing.guidance,
      skills,
      work: work.map((item) => workView(item, operator, client)),
      triggers: triggers.map((item) => ({ id: item._id, name: item.name, state: item.state, reason: operator ? (item.pausedReason ?? null) : null, nextAt: item.nextAt })),
      /** Who else relies on what it owns. */
      dependents: (await previewChange(ctx, ctx.workspaceId, what, "archived")).consumers.map((item) => ({ name: item.name, skill: item.skill })),
      moves: operator ? await moves(ctx, what, standing.state) : [],
      events: await events(ctx, (item) => item.roleId === what.key || item.otherRoleId === what.key),
    };
  },
});

export const skill = workspaceQuery({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const access = await enter(ctx, "read");
    const what = subject("skill", args.key);
    if (what.kind !== "skill") notFound();
    const { contract } = what;
    const operator = access.operator && ctx.role !== "viewer";
    const standing = await stateOf(ctx, ctx.workspaceId, what);
    const work = await ctx.db.query("engineeringOsWork").withIndex("by_skill", (q) => q.eq("workspaceId", ctx.workspaceId).eq("skillSlug", contract.slug)).order("desc").take(50);
    const owner = await ownerOf(ctx, ctx.workspaceId, contract);
    const client = await clientName(ctx, access.fixture.clientId);
    const targets = [];
    if (operator) {
      for (const role of everyone()) {
        if (role.id === owner.roleId) continue;
        const proposal = { sourceRoleId: owner.roleId, targetRoleId: role.id, skillSlug: contract.slug, version: contract.version };
        targets.push({ id: role.id, name: role.name, double: isTestDouble(REGISTRY, role.id), share: await proposalBlockers(ctx, ctx.workspaceId, { ...proposal, intent: "share" }), transfer: await proposalBlockers(ctx, ctx.workspaceId, { ...proposal, intent: "transfer" }) });
      }
    }
    return {
      ...(await skillRow(ctx, contract)),
      operator,
      revision: standing.revision,
      guidance: standing.guidance,
      effects: contract.effects,
      /** Names of tools say how an agent works inside, so only an operator sees them. */
      toolNames: operator ? contract.tools : [],
      uses: (await consumersOf(ctx, ctx.workspaceId, contract)).map((row) => ({ roleId: row.roleId, name: row.name, on: row.on, owner: row.owner })),
      builtIn: contract.handler.kind === "none" ? contract.handler.phase : null,
      work: work.map((item) => workView(item, operator, client)),
      neverMoved: NEVER_MOVED,
      targets,
      moves: operator ? await moves(ctx, what, standing.state) : [],
      events: await events(ctx, (item) => item.skillKey === what.key),
    };
  },
});

export const preview = workspaceQuery({
  args: { kind: lifecycleKind, key: v.string(), to: lifecycleState },
  handler: async (ctx, args) => {
    const what = subject(args.kind, args.key);
    const { state } = await stateOf(ctx, ctx.workspaceId, what);
    await enter(ctx, actionFor(state, args.to));
    return previewChange(ctx, ctx.workspaceId, what, args.to);
  },
});

/** The result of one finished piece of work, as it was made, under the agent that made it. Read-only, and checked now. */
export const output = workspaceQuery({
  // Text, not an id: it comes from an address, and one that was mistyped is "Not found.", not a fault.
  args: { workId: v.string() },
  handler: async (ctx, args) => {
    const access = await enter(ctx, "read");
    const id = ctx.db.normalizeId("engineeringOsWork", args.workId);
    const row = id ? await ctx.db.get(id) : null;
    if (!row || row.workspaceId !== ctx.workspaceId) notFound();
    return { ...workView(row, access.operator, await clientName(ctx, access.fixture.clientId)), output: row.output ? (JSON.parse(row.output) as unknown) : null };
  },
});

export const transfer = workspaceQuery({
  args: { transferId: v.string() },
  handler: async (ctx, args) => {
    const access = await enter(ctx, "read");
    const id = ctx.db.normalizeId("engineeringOsTransfers", args.transferId);
    const row = id ? await ctx.db.get(id) : null;
    if (!row || row.workspaceId !== ctx.workspaceId) notFound();
    const operator = access.operator && ctx.role !== "viewer";
    const contract = findContract(REGISTRY, row.skillSlug, row.version);
    return {
      id: row._id,
      operator,
      intent: row.intent,
      status: row.status,
      skill: nameOfSkill(row),
      source: nameOf(row.sourceRoleId),
      target: nameOf(row.targetRoleId),
      reason: row.reason,
      failure: row.failure ?? null,
      evidence: row.evidence
        ? { input: JSON.parse(row.evidence.input) as unknown, source: JSON.parse(row.evidence.source) as unknown, candidate: JSON.parse(row.evidence.candidate) as unknown, differences: row.evidence.differences, problems: row.evidence.problems, digest: row.evidence.digest, by: await person(ctx, row.evidence.comparedBy), at: row.evidence.comparedAt }
        : null,
      decision: row.decision ? { by: await person(ctx, row.decision.by), at: row.decision.at, note: row.decision.note } : null,
      /** Why it cannot be approved now. */
      stale: row.status === "passed" ? await staleness(ctx, row) : [],
      ownerRevision: contract.ok ? (await ownerOf(ctx, ctx.workspaceId, contract.found)).revision : 0,
      reversal: row.status === "committed" ? await reversalBlockers(ctx, row) : null,
      neverMoved: NEVER_MOVED,
      events: await events(ctx, (item) => item.transferId === row._id),
    };
  },
});

// ---------- Requests. Each names its own permission, happens once, and leaves an event. ----------

const operationId = v.string();

export const changeState = workspaceMutation({
  args: { operationId, kind: lifecycleKind, key: v.string(), to: lifecycleState, reason: v.string(), guidance: v.optional(v.string()), expectedRevision: v.number(), previewDigest: v.string(), confirmed: v.boolean() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, confirmed, ...request }) => {
    const what = subject(request.kind, request.key);
    await enter(ctx, actionFor((await stateOf(ctx, ctx.workspaceId, what)).state, request.to));
    if (!confirmed) throw userError("Confirm that you have read what this changes.");
    return change(ctx, operationOf(ctx, id), what, { ...request, key: what.key });
  },
});

export const review = workspaceMutation({
  args: { operationId, kind: lifecycleKind, key: v.string(), note: v.string(), expectedRevision: v.number() },
  syntheticToo: true,
  handler: async (ctx, args) => {
    await enter(ctx, "review");
    return reviewRestored(ctx, operationOf(ctx, args.operationId), subject(args.kind, args.key), { note: args.note, expectedRevision: args.expectedRevision });
  },
});

const intent = v.union(v.literal("share"), v.literal("transfer"));

export const start = workspaceMutation({
  args: { operationId, sourceRoleId: v.string(), targetRoleId: v.string(), skillSlug: v.string(), version: v.number(), intent, reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...proposal }) => {
    const { fixture } = await enter(ctx, proposal.intent);
    const source = findRole(REGISTRY, proposal.sourceRoleId);
    const target = findRole(REGISTRY, proposal.targetRoleId);
    if (!source.ok || !target.ok) notFound();
    return startTransfer(ctx, operationOf(ctx, id), { ...proposal, sourceRoleId: source.found.id, targetRoleId: target.found.id, fixture });
  },
});

/** The transfer, once the caller is known to hold the permission its kind needs. */
async function own(ctx: Ctx, transferId: Id<"engineeringOsTransfers">) {
  const row = await ctx.db.get(transferId);
  if (!row || row.workspaceId !== ctx.workspaceId) notFound();
  await enter(ctx, row.intent);
  return row;
}

export const compare = workspaceMutation({
  args: { operationId, transferId: v.id("engineeringOsTransfers") },
  syntheticToo: true,
  handler: async (ctx, args) => {
    await own(ctx, args.transferId);
    return compareTransfer(ctx, operationOf(ctx, args.operationId), args.transferId);
  },
});

export const approve = workspaceMutation({
  args: { operationId, transferId: v.id("engineeringOsTransfers"), evidenceDigest: v.string(), note: v.string(), confirmed: v.boolean() },
  syntheticToo: true,
  handler: async (ctx, args) => {
    await own(ctx, args.transferId);
    if (!args.confirmed) throw userError("Confirm that you have read the comparison.");
    return commitTransfer(ctx, operationOf(ctx, args.operationId), args.transferId, { evidenceDigest: args.evidenceDigest, note: args.note });
  },
});

export const cancel = workspaceMutation({
  args: { operationId, transferId: v.id("engineeringOsTransfers"), reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, args) => {
    await own(ctx, args.transferId);
    return cancelTransfer(ctx, operationOf(ctx, args.operationId), args.transferId, args.reason);
  },
});

export const reverse = workspaceMutation({
  args: { operationId, transferId: v.id("engineeringOsTransfers"), expectedOwnerRevision: v.number(), reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, args) => {
    await own(ctx, args.transferId);
    return reverseTransfer(ctx, operationOf(ctx, args.operationId), args.transferId, { expectedOwnerRevision: args.expectedOwnerRevision, reason: args.reason });
  },
});

export const endUse = workspaceMutation({
  args: { operationId, roleId: v.string(), skillSlug: v.string(), version: v.number(), reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...request }) => {
    await enter(ctx, "share");
    return revokeUse(ctx, operationOf(ctx, id), request);
  },
});

/** Runs an example skill once, in the pretend queue. */
export const runExample = workspaceMutation({
  args: { roleId: v.string(), skillSlug: v.string(), version: v.number(), file: v.optional(v.boolean()) },
  syntheticToo: true,
  handler: async (ctx, args) => {
    const { fixture } = await enter(ctx, "dispatch");
    const contract = findContract(REGISTRY, args.skillSlug, args.version);
    const payload = contract.ok ? exampleInput(contract.found, fixture.clientId) : null;
    if (payload === null) return { ok: false as const, reason: "no_example" };
    return enqueue(ctx, { workspaceId: ctx.workspaceId, userId: ctx.identity.subject, fixtureId: fixture._id, roleId: args.roleId, skillSlug: args.skillSlug, version: args.version, payload }, { origin: "person", clientId: fixture.clientId }, args.file === true);
  },
});

/** The writes of an approved share or transfer, as a transaction of their own. Only `approve` calls it, after its checks. */
export const commit = internalMutation({
  args: { transferId: v.id("engineeringOsTransfers"), by: v.string(), note: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.transferId);
    if (!row || row.status !== "passed" || (await staleness(ctx, row)).length) throw userError("This is no longer ready to be approved.");
    await applyTransfer(ctx, row, args.by, args.note);
    return null;
  },
});
