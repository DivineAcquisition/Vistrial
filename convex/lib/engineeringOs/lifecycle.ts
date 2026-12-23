/**
 * Moving an agent, or one version of a skill, between states in one synthetic workspace: what may follow what, what a
 * change would touch, and making it (docs/engineering-os/agent-lifecycle.md). The guard that stops work is not here
 * but in lib/agentLifecycle.ts, where the product's own run path reads it.
 */
import { isAgentLive } from "../../catalog";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { internal } from "../../_generated/api";
import { lifecycleRow, skillKey, type LifecycleKind, type LifecycleState } from "../agentLifecycle";
import type { EngineeringOsAction } from "./access";
import { inputProblem, outputProblem, type SkillContract } from "./contracts";
import { canonical, digestOf } from "./digest";
import { isSimulated } from "./director/shapes";
import { bindingFor } from "./eligibility";
import { once, cleanReason, type Operation } from "./operations";
import { REGISTRY, findContract, findRole, isTestDouble, roleStatus, type Registry, type RoleDefinition } from "./registry";

type Ctx = Pick<QueryCtx | MutationCtx, "db">;

export const NEXT: Record<LifecycleState, readonly LifecycleState[]> = {
  available: ["experimental", "active", "archived", "deprecated"],
  experimental: ["available", "archived", "deprecated"],
  active: ["available", "archived", "deprecated"],
  archived: ["available"],
  deprecated: ["archived", "available"],
};

/** The permission a change needs. */
export function actionFor(from: LifecycleState, to: LifecycleState): EngineeringOsAction {
  if (to === "available" && (from === "archived" || from === "deprecated")) return "restore";
  return to === "active" || to === "experimental" ? "activate" : "archive";
}

export type Subject = { kind: "agent"; key: string; role: RoleDefinition } | { kind: "skill"; key: string; contract: SkillContract };

/** The agent or skill version a key names, or null. Never a legacy catalog agent, which this page only lists. */
export function subjectOf(kind: LifecycleKind, key: string, registry: Registry = REGISTRY): Subject | null {
  if (kind === "agent") {
    const role = findRole(registry, key);
    return role.ok ? { kind, key: role.found.id, role: role.found } : null;
  }
  const [, slug, version] = /^([a-z0-9-]+)@(\d+)$/.exec(key) ?? [];
  const contract = slug ? findContract(registry, slug, Number(version)) : null;
  return contract?.ok ? { kind, key: skillKey(slug, contract.found.version), contract: contract.found } : null;
}

export const nameOf = (id: string, registry: Registry = REGISTRY) => {
  const role = findRole(registry, id);
  return role.ok ? role.found.name : id;
};

/**
 * Where something nobody has changed stands, read from what the product already keeps:
 * an agent switched on (or suggesting) is active, a retired one deprecated, any other available; one allowed an example
 * skill in this workspace is experimental. A skill that runs in the product is active, an example experimental, a
 * reserved one available.
 */
async function untouchedState(ctx: Ctx, workspaceId: Id<"workspaces">, subject: Subject): Promise<LifecycleState> {
  if (subject.kind === "skill") return subject.contract.handler.kind === "none" ? "available" : subject.contract.exampleOnly ? "experimental" : "active";
  const slug = subject.role.agentSlug;
  const agent = slug ? await ctx.db.query("agents").withIndex("by_slug", (q) => q.eq("slug", slug)).first() : null;
  if (agent?.retired) return "deprecated";
  if (agent && isAgentLive(agent)) {
    const link = await ctx.db.query("workspaceAgents").withIndex("by_workspace_agent", (q) => q.eq("workspaceId", workspaceId).eq("agentId", agent._id)).first();
    if (link && link.state !== "off") return "active";
  }
  return (await grantsOf(ctx, workspaceId, subject.key)).some((row) => row.state === "enabled") ? "experimental" : "available";
}

export type Standing = { state: LifecycleState; revision: number; reviewPending: boolean; guidance: string | null; changedAt: number | null };

export async function stateOf(ctx: Ctx, workspaceId: Id<"workspaces">, subject: Subject): Promise<Standing> {
  const row = await lifecycleRow(ctx, workspaceId, subject.kind, subject.key);
  if (!row) return { state: await untouchedState(ctx, workspaceId, subject), revision: 0, reviewPending: false, guidance: null, changedAt: null };
  return { state: row.state, revision: row.revision, reviewPending: row.reviewPending, guidance: row.guidance ?? null, changedAt: row.changedAt };
}

/** Grants of skills in the registry. Being allowed one of Director's pretend skills makes nobody experimental or active. */
export async function grantsOf(ctx: Ctx, workspaceId: Id<"workspaces">, roleId?: string): Promise<Doc<"engineeringOsGrants">[]> {
  const rows = await ctx.db
    .query("engineeringOsGrants")
    .withIndex("by_binding", (q) => (roleId === undefined ? q.eq("workspaceId", workspaceId) : q.eq("workspaceId", workspaceId).eq("roleId", roleId)))
    .collect();
  return rows.filter((row) => !isSimulated(row.skillSlug));
}

export async function ownerOf(ctx: Ctx, workspaceId: Id<"workspaces">, contract: SkillContract): Promise<{ roleId: string; revision: number; previous: string | null }> {
  const row = await ctx.db
    .query("engineeringOsOwners")
    .withIndex("by_skill", (q) => q.eq("workspaceId", workspaceId).eq("skillSlug", contract.slug).eq("version", contract.version))
    .unique();
  if (row) return { roleId: row.ownerRoleId, revision: row.revision, previous: row.previousRoleId };
  return { roleId: "agentSlug" in contract.owner ? contract.owner.agentSlug : contract.owner.roleId, revision: 0, previous: null };
}

/** Everyone allowed this exact version here, and whether that is on. */
export async function consumersOf(ctx: Ctx, workspaceId: Id<"workspaces">, contract: SkillContract, registry: Registry = REGISTRY) {
  const owner = (await ownerOf(ctx, workspaceId, contract)).roleId;
  const rows = (await grantsOf(ctx, workspaceId)).filter((row) => row.skillSlug === contract.slug && row.version === contract.version);
  const out = [];
  for (const row of rows) if (await bindingFor(ctx, workspaceId, registry, row.roleId, contract)) out.push({ roleId: row.roleId, name: nameOf(row.roleId, registry), on: row.state === "enabled", owner: row.roleId === owner });
  return out;
}

/**
 * Whether the contract still holds, worked out now from its own examples: the good ones fit, the bad ones are refused,
 * and an example skill gives the answer written down. It says nothing about a model's work.
 */
export function testStatus(contract: SkillContract): "passing" | "failing" | "notBuilt" {
  const { input, output, refused } = contract.examples;
  const { handler } = contract;
  const holds =
    inputProblem(contract, input) === null &&
    outputProblem(contract, output) === null &&
    refused.every((bad) => bad.problem.test(inputProblem(contract, bad.input) ?? "")) &&
    (handler.kind !== "code" || canonical(handler.compute(input as never)) === canonical(output));
  return !holds ? "failing" : handler.kind === "none" ? "notBuilt" : "passing";
}

const OPEN_TRANSFER: ReadonlySet<Doc<"engineeringOsTransfers">["status"]> = new Set(["candidate", "passed"]);
export async function openTransfers(ctx: Ctx, workspaceId: Id<"workspaces">) {
  return (await ctx.db.query("engineeringOsTransfers").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).collect()).filter((row) => OPEN_TRANSFER.has(row.status));
}

/** Queued and running work, up to `limit` of each. */
async function openWork(ctx: Ctx, workspaceId: Id<"workspaces">, subject: Subject, limit: number) {
  const of = (status: "queued" | "running") =>
    subject.kind === "agent"
      ? ctx.db.query("engineeringOsWork").withIndex("by_role_status", (q) => q.eq("workspaceId", workspaceId).eq("roleId", subject.key).eq("status", status)).take(limit)
      : ctx.db.query("engineeringOsWork").withIndex("by_skill_status", (q) => q.eq("workspaceId", workspaceId).eq("skillSlug", subject.contract.slug).eq("version", subject.contract.version).eq("status", status)).take(limit);
  return { queued: await of("queued"), running: await of("running") };
}

export async function triggersOf(ctx: Ctx, workspaceId: Id<"workspaces">, subject: Subject) {
  return subject.kind === "agent"
    ? ctx.db.query("engineeringOsTriggers").withIndex("by_role", (q) => q.eq("workspaceId", workspaceId).eq("roleId", subject.key)).collect()
    : ctx.db.query("engineeringOsTriggers").withIndex("by_skill", (q) => q.eq("workspaceId", workspaceId).eq("skillSlug", subject.contract.slug).eq("version", subject.contract.version)).collect();
}

/** What stops an agent or skill being made active. Each is something a person can go and look at. */
async function activationBlockers(ctx: Ctx, workspaceId: Id<"workspaces">, subject: Subject, standing: Standing, registry: Registry): Promise<string[]> {
  const out: string[] = [];
  if (standing.reviewPending) out.push("It was restored and has not been reviewed yet.");
  if (subject.kind === "skill") {
    if (subject.contract.handler.kind === "none") out.push("This skill is not built.");
    else if (testStatus(subject.contract) !== "passing") out.push("Its checks do not pass.");
    return out;
  }
  if (!isTestDouble(registry, subject.key) && roleStatus(registry, subject.role) !== "active") out.push(`${subject.role.name} is planned. Nothing of its own is built to run.`);
  const grants = (await grantsOf(ctx, workspaceId, subject.key)).filter((row) => row.state === "enabled");
  if (!grants.length) out.push("It is not allowed any skill here.");
  for (const grant of grants) {
    const contract = findContract(registry, grant.skillSlug, grant.version);
    if (!contract.ok || !(await bindingFor(ctx, workspaceId, registry, subject.key, contract.found))) {
      out.push(`It is allowed ${skillKey(grant.skillSlug, grant.version)}, which it may not use.`);
      continue;
    }
    if (testStatus(contract.found) !== "passing") out.push(`The checks of ${contract.found.name} do not pass.`);
    const state = (await lifecycleRow(ctx, workspaceId, "skill", skillKey(grant.skillSlug, grant.version)))?.state;
    if (state && state !== "active" && state !== "experimental") out.push(`${contract.found.name} version ${grant.version} is ${state}.`);
  }
  return out;
}

const SHOWN = 20;
/** More than this and the preview says "or more". The change itself has no limit. */
const COUNTED = 200;

/**
 * What a change would touch. `jobs` false leaves the queue unread, for the change itself: reading a busy queue would put
 * stopping an agent in line behind the very work it is meant to stop.
 */
export async function previewChange(ctx: Ctx, workspaceId: Id<"workspaces">, subject: Subject, to: LifecycleState, registry: Registry = REGISTRY, jobs = true) {
  const standing = await stateOf(ctx, workspaceId, subject);
  const stops = to !== "active" && to !== "experimental";
  const work = jobs ? await openWork(ctx, workspaceId, subject, COUNTED) : { queued: [], running: [] };
  const triggers = await triggersOf(ctx, workspaceId, subject);
  const transfers = (await openTransfers(ctx, workspaceId)).filter((row) => (subject.kind === "agent" ? row.sourceRoleId === subject.key || row.targetRoleId === subject.key : skillKey(row.skillSlug, row.version) === subject.key));
  const blockers: string[] = [];
  const consumers: { skill: string; roleId: string; name: string }[] = [];

  if (!NEXT[standing.state].includes(to)) blockers.push(`Something ${standing.state} cannot become ${to}.`);
  if (to === "active" || to === "experimental") blockers.push(...(await activationBlockers(ctx, workspaceId, subject, standing, registry)));
  if (stops && transfers.length) blockers.push("A share or transfer of it is under way. Finish or cancel that first.");

  if (subject.kind === "skill") {
    for (const row of await consumersOf(ctx, workspaceId, subject.contract, registry)) if (row.on) consumers.push({ skill: subject.contract.name, roleId: row.roleId, name: row.name });
    // The owner's own use goes with the skill. Another agent's has to be ended on purpose first.
    const owner = (await ownerOf(ctx, workspaceId, subject.contract)).roleId;
    const others = consumers.filter((row) => row.roleId !== owner);
    if ((to === "archived" || to === "deprecated") && others.length) blockers.push(`${others.map((row) => row.name).join(" and ")} still ${others.length === 1 ? "uses" : "use"} this version. End that first.`);
  } else {
    for (const contract of registry.contracts) {
      if ((await ownerOf(ctx, workspaceId, contract)).roleId !== subject.key) continue;
      for (const row of await consumersOf(ctx, workspaceId, contract, registry)) if (row.on && row.roleId !== subject.key) consumers.push({ skill: contract.name, roleId: row.roleId, name: row.name });
    }
  }
  const active = triggers.filter((row) => row.state === "active");
  const facts = {
    subject: { kind: subject.kind, key: subject.key, name: subject.kind === "agent" ? subject.role.name : `${subject.contract.name} version ${subject.contract.version}` },
    from: standing.state,
    to,
    revision: standing.revision,
    work: { queued: work.queued.length, running: work.running.length, more: work.queued.length === COUNTED || work.running.length === COUNTED },
    jobs: [...work.running, ...work.queued].slice(0, SHOWN).map((row) => ({ id: row._id, status: row.status, skillSlug: row.skillSlug, roleId: row.roleId })),
    triggers: active.map((row) => ({ id: row._id, name: row.name })),
    consumers,
    blockers,
  };
  // A decision made on an older picture is refused. Jobs are shown but are not part of it: they come and go, and if they
  // counted a busy agent could never be stopped.
  const digest = await digestOf({ subject: facts.subject, from: facts.from, to, triggers: facts.triggers, consumers, blockers, transfers: transfers.map((row) => [row._id, row.status]), standing });
  return { ...facts, digest };
}

export type ChangeRequest = { kind: LifecycleKind; key: string; to: LifecycleState; reason: string; guidance?: string; expectedRevision: number; previewDigest: string; };
export type ChangeReceipt =
  | { outcome: "changed"; subject: string; from: LifecycleState; to: LifecycleState; revision: number; paused: number }
  | { outcome: "stale" }
  | { outcome: "blocked"; blockers: string[] };

const VERB: Record<LifecycleState, string> = { available: "made available", experimental: "opened for simulation", active: "made active", archived: "archived", deprecated: "retired" };

/**
 * Makes the change, in one transaction with its event and the new revision. The revision is what stops old work: the
 * guard reads it, so nothing depends on the tidying that follows. The caller has checked who is asking.
 */
export async function changeState(ctx: MutationCtx, operation: Operation, subject: Subject, request: ChangeRequest, registry: Registry = REGISTRY) {
  const reason = cleanReason(request.reason);
  return once<ChangeReceipt>(ctx, operation, { change: request }, async () => {
    const { workspaceId, actor } = operation;
    const preview = await previewChange(ctx, workspaceId, subject, request.to, registry, false);
    if (preview.revision !== request.expectedRevision || preview.digest !== request.previewDigest) return { receipt: { outcome: "stale" } };
    if (preview.blockers.length) return { receipt: { outcome: "blocked", blockers: preview.blockers } };
    const guidance = request.guidance?.trim().slice(0, 300);
    if (request.to === "deprecated" && !guidance) return { receipt: { outcome: "blocked", blockers: ["Say what to use instead."] } };

    const row = await lifecycleRow(ctx, workspaceId, subject.kind, subject.key);
    const now = Date.now();
    const restored = preview.from === "archived" || (preview.from === "deprecated" && request.to === "available");
    const next = {
      state: request.to,
      revision: preview.revision + 1,
      // Kept through a second trip to the archive, so archiving and restoring is not a way round the review.
      reviewPending: restored || (row?.reviewPending ?? false),
      guidance: request.to === "deprecated" ? guidance : undefined,
      changedBy: actor,
      changedAt: now,
    };
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert("agentLifecycles", { workspaceId, kind: subject.kind, key: subject.key, ...next });

    const paused = await pauseSchedules(ctx, workspaceId, subject, request.to);
    await ctx.scheduler.runAfter(0, internal.engineeringOsWork.cleanup, { workspaceId, kind: subject.kind, key: subject.key, revision: next.revision, marked: 0 });
    return {
      receipt: { outcome: "changed", subject: preview.subject.name, from: preview.from, to: request.to, revision: next.revision, paused },
      event: {
        action: request.to === "archived" ? "archived" : restored ? "restored" : request.to === "deprecated" ? "deprecated" : request.to === "active" ? "activated" : "changed",
        summary: `${preview.subject.name} was ${restored ? "restored, to be reviewed" : VERB[request.to]}.`,
        reason,
        ...(subject.kind === "agent" ? { roleId: subject.key } : { skillKey: subject.key }),
      },
    };
  });
}

export const TIDY_BATCH = 25;

async function pauseSchedules(ctx: MutationCtx, workspaceId: Id<"workspaces">, subject: Subject, state: LifecycleState): Promise<number> {
  const active = (await triggersOf(ctx, workspaceId, subject)).filter((row) => row.state === "active");
  for (const row of active) await ctx.db.patch(row._id, { state: "paused", pausedReason: `${subject.kind}_${state}`, changedAt: Date.now() });
  return active.length;
}

/**
 * Marks work the change has already made impossible, a batch at a time. Only for show: the guard refuses that work
 * whether or not this ever runs. It can be run again at any point.
 */
export async function tidy(ctx: MutationCtx, workspaceId: Id<"workspaces">, subject: Subject, state: LifecycleState): Promise<{ blocked: number; more: boolean }> {
  const now = Date.now();
  const { queued, running } = await openWork(ctx, workspaceId, subject, TIDY_BATCH);
  // Something asked for since is under the new revision, and is not this change's to mark.
  const revision = (await lifecycleRow(ctx, workspaceId, subject.kind, subject.key))?.revision ?? 0;
  const old = (row: Doc<"engineeringOsWork">) => (row.ticket?.lifecycle[subject.kind] ?? 0) !== revision;
  const reason = state === "archived" || state === "deprecated" ? `${subject.kind}_${state}` : "work_out_of_date";
  const mine = queued.filter(old);
  for (const row of mine) await ctx.db.patch(row._id, { status: "blocked", reason, finishedAt: now, filing: row.filing.state === "unsent" ? { state: "cancelled", at: now } : row.filing });
  // Running work is left to finish into history. Something already handed over may or may not have arrived: say so.
  for (const row of running.filter(old)) if (row.filing.state === "submitted") await ctx.db.patch(row._id, { status: "done", keptAsHistory: true, finishedAt: now, filing: { ...row.filing, state: "unknown" } });
  return { blocked: mine.length, more: mine.length > 0 && queued.length === TIDY_BATCH };
}

export type ReviewReceipt = { outcome: "reviewed"; subject: string } | { outcome: "stale" } | { outcome: "blocked"; blockers: string[] };

/** Clears "to be reviewed" after a restore. It allows nothing: making it active is a separate request. */
export async function reviewRestored(ctx: MutationCtx, operation: Operation, subject: Subject, request: { note: string; expectedRevision: number }) {
  const reason = cleanReason(request.note);
  return once<ReviewReceipt>(ctx, operation, { review: { kind: subject.kind, key: subject.key, ...request } }, async () => {
    const row = await lifecycleRow(ctx, operation.workspaceId, subject.kind, subject.key);
    if (!row || row.revision !== request.expectedRevision) return { receipt: { outcome: "stale" } };
    if (!row.reviewPending || row.state !== "available") return { receipt: { outcome: "blocked", blockers: ["There is nothing to review."] } };
    await ctx.db.patch(row._id, { reviewPending: false });
    const name = subject.kind === "agent" ? subject.role.name : subject.contract.name;
    return { receipt: { outcome: "reviewed", subject: name }, event: { action: "reviewed", summary: `${name} was reviewed after its restore.`, reason, ...(subject.kind === "agent" ? { roleId: subject.key } : { skillKey: subject.key }) } };
  });
}
