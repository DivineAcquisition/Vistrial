/**
 * Letting another agent use one version of a skill (share) or own it (transfer), in one synthetic workspace. It is
 * staged: a candidate that can do nothing, a comparison against the owner on the same input, then a separate decision.
 * Never moved with it: tools, credentials, memory, conversations, schedules, past approvals or old work.
 */
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { internal } from "../../_generated/api";
import { lifecycleRow, skillKey } from "../agentLifecycle";
import { userError } from "../errors";
import { outputProblem, type SkillContract } from "./contracts";
import { digestOf } from "./digest";
import { bindingFor, eligibilityOf } from "./eligibility";
import { nameOf, openTransfers, ownerOf, stateOf, subjectOf } from "./lifecycle";
import { cleanReason, once, type Operation } from "./operations";
import { REGISTRY, findContract, findRole, isTestDouble } from "./registry";

type Ctx = Pick<QueryCtx | MutationCtx, "db">;
type Transfer = Doc<"engineeringOsTransfers">;
export type Proposal = { sourceRoleId: string; targetRoleId: string; skillSlug: string; version: number; intent: "share" | "transfer" };

export const NEVER_MOVED = ["Tools and permissions", "Credentials", "Memory and conversations", "Schedules", "Past approvals", "Finished and queued work"] as const;

/** How an agent does a skill. A test double has its own way; a role uses the skill's own code. Undefined when it has none. */
export function produce(roleId: string, contract: SkillContract, input: unknown): unknown {
  const double = REGISTRY.testDoubles.find((row) => row.id === roleId);
  if (double) return double.run(contract.slug, contract.version, input);
  return contract.handler.kind === "code" ? contract.handler.compute(input as never) : undefined;
}

async function pinsOf(ctx: Ctx, workspaceId: Id<"workspaces">, proposal: Proposal, contract: SkillContract): Promise<Transfer["pins"]> {
  const revision = async (kind: "agent" | "skill", key: string) => (await lifecycleRow(ctx, workspaceId, kind, key))?.revision ?? 0;
  return {
    source: await revision("agent", proposal.sourceRoleId),
    target: await revision("agent", proposal.targetRoleId),
    skill: await revision("skill", skillKey(proposal.skillSlug, proposal.version)),
    owner: (await ownerOf(ctx, workspaceId, contract)).revision,
  };
}

/** Everything that rules this out before any comparison. */
export async function proposalBlockers(ctx: Ctx, workspaceId: Id<"workspaces">, proposal: Proposal, except?: Id<"engineeringOsTransfers">): Promise<string[]> {
  const source = findRole(REGISTRY, proposal.sourceRoleId);
  const target = findRole(REGISTRY, proposal.targetRoleId);
  const contract = findContract(REGISTRY, proposal.skillSlug, proposal.version);
  if (!source.ok || !target.ok) return ["That agent does not exist here."];
  if (!contract.ok) return ["That version of the skill does not exist."];
  const skill = contract.found;
  const out: string[] = [];
  if (source.found.id === target.found.id) out.push("Choose a different agent.");
  if ((await ownerOf(ctx, workspaceId, skill)).roleId !== source.found.id) out.push(`${source.found.name} does not own this version.`);
  if (skill.handler.kind === "none") out.push("This skill is not built, so there is nothing to compare.");
  if (skill.tools.length) out.push(`It needs ${skill.tools.length} ${skill.tools.length === 1 ? "tool" : "tools"} ${target.found.name} is not allowed. Each needs its own approval, which cannot be given here.`);
  else if (skill.handler.kind !== "none" && !skill.comparison) out.push("Nobody has said how another agent's work on this skill should be judged.");
  if (!isTestDouble(REGISTRY, target.found.id)) out.push(`${target.found.name} has nothing of its own built to try the skill with.`);
  for (const [role, id] of [[source.found.name, source.found.id], [target.found.name, target.found.id]]) {
    const state = (await stateOf(ctx, workspaceId, subjectOf("agent", id)!)).state;
    if (state === "archived" || state === "deprecated") out.push(`${role} is ${state}.`);
  }
  const version = (await stateOf(ctx, workspaceId, subjectOf("skill", skillKey(skill.slug, skill.version))!)).state;
  if (version === "archived" || version === "deprecated") out.push(`This version is ${version}.`);
  const has = await grantFor(ctx, workspaceId, target.found.id, skill);
  if (has?.state === "disabled") out.push(`${target.found.name}'s use of it was switched off on purpose.`);
  if (has?.state === "enabled" && proposal.intent === "share") out.push(`${target.found.name} can already use it.`);
  if ((await openTransfers(ctx, workspaceId)).some((row) => row._id !== except && row.skillSlug === skill.slug && row.version === skill.version)) out.push("Another share or transfer of this version is under way.");
  return out;
}

const grantFor = (ctx: Ctx, workspaceId: Id<"workspaces">, roleId: string, contract: SkillContract) =>
  ctx.db
    .query("engineeringOsGrants")
    .withIndex("by_binding", (q) => q.eq("workspaceId", workspaceId).eq("roleId", roleId).eq("skillSlug", contract.slug).eq("version", contract.version))
    .unique();

const about = (row: Proposal) => ({ roleId: row.sourceRoleId, otherRoleId: row.targetRoleId, skillKey: skillKey(row.skillSlug, row.version) });
const what = (row: Proposal, contract: SkillContract) => `${contract.name} version ${row.version}`;

export type StartReceipt = { outcome: "started"; transferId: Id<"engineeringOsTransfers"> } | { outcome: "blocked"; blockers: string[] };

export async function startTransfer(ctx: MutationCtx, operation: Operation, input: Proposal & { fixture: Doc<"engineeringOsFixtures">; reason: string }) {
  const { fixture, reason: given, ...proposal } = input;
  const reason = cleanReason(given);
  return once<StartReceipt>(ctx, operation, { start: { ...proposal, reason } }, async () => {
    const { workspaceId, actor } = operation;
    const blockers = await proposalBlockers(ctx, workspaceId, proposal);
    if (blockers.length) return { receipt: { outcome: "blocked", blockers } };
    const contract = contractOf(proposal);
    const now = Date.now();
    const transferId = await ctx.db.insert("engineeringOsTransfers", { workspaceId, clientId: fixture.clientId, fixtureId: fixture._id, ...proposal, status: "candidate", reason, pins: await pinsOf(ctx, workspaceId, proposal, contract), createdBy: actor, createdAt: now, changedAt: now });
    return {
      receipt: { outcome: "started", transferId },
      event: { action: "transferStarted", ...about(proposal), transferId, reason, summary: `${proposal.intent === "share" ? "Sharing" : "Transferring"} ${what(proposal, contract)} with ${nameOf(proposal.targetRoleId)} was started, for comparison only.` },
    };
  });
}

const contractOf = (row: Pick<Transfer, "skillSlug" | "version">): SkillContract => {
  const contract = findContract(REGISTRY, row.skillSlug, row.version);
  if (!contract.ok) throw userError("That version of the skill does not exist.");
  return contract.found;
};

type Leaf = string | number | boolean | null;
const NOTHING = "none";
/** Every value by its place. A plain list is one value: it is the same or it is not. */
function leaves(value: unknown, path = "", out = new Map<string, Leaf>()): Map<string, Leaf> {
  if (Array.isArray(value) && value.every((row) => row === null || typeof row !== "object")) out.set(path, value.length ? value.join(", ") : NOTHING);
  else if (value && typeof value === "object") {
    const entries = Array.isArray(value) ? value.map((row, index) => [String(index), row] as const) : Object.entries(value);
    for (const [key, inner] of entries) leaves(inner, path ? `${path}.${key}` : key, out);
  } else if (value !== undefined) out.set(path, value as Leaf);
  return out;
}

/** Field by field. A different word where words are free is harmless; any other difference, or a gap, matters. */
export function compareOutputs(contract: SkillContract, source: unknown, candidate: unknown) {
  const [a, b] = [leaves(source), leaves(candidate)];
  const out: NonNullable<Transfer["evidence"]>["differences"] = [];
  for (const field of new Set([...a.keys(), ...b.keys()])) {
    const [left, right] = [a.get(field), b.get(field)];
    if (left === right) continue;
    const free = contract.comparison!.wording.includes(field.replace(/\.\d+(?=\.|$)/g, ".*"));
    const gone = right === undefined || right === "" || right === NOTHING;
    out.push({ field, kind: gone ? "missing" : free ? "wording" : "business", source: left === undefined ? "" : String(left), candidate: right === undefined ? "" : String(right) });
  }
  return out;
}

export type CompareReceipt = { outcome: "passed" | "failed"; problems: string[] } | { outcome: "stale" };

/** Runs both on the same input and keeps the result. It gives the candidate nothing, whatever the result. */
export async function compareTransfer(ctx: MutationCtx, operation: Operation, transferId: Id<"engineeringOsTransfers">) {
  return once<CompareReceipt>(ctx, operation, { compare: transferId }, async () => {
    const row = await ctx.db.get(transferId);
    if (!row || (row.status !== "candidate" && row.status !== "passed")) return { receipt: { outcome: "stale" } };
    const { workspaceId, actor } = operation;
    const contract = contractOf(row);
    const { fixture, policy } = contract.comparison!;
    const input = fixture.input(row.clientId);
    const problems = await proposalBlockers(ctx, workspaceId, row, row._id);

    // The owner runs under its own permission. The candidate has none yet: it only has to be a valid thing to try.
    const may = await eligibilityOf(ctx, { workspaceId, userId: actor, fixtureId: row.fixtureId, roleId: row.sourceRoleId, skillSlug: row.skillSlug, version: row.version, payload: input });
    if (!may.canExecute) problems.push(`${nameOf(row.sourceRoleId)} may not run it now, so there is nothing to compare with (${may.reason}).`);
    const source = produce(row.sourceRoleId, contract, input);
    const candidate = produce(row.targetRoleId, contract, input);
    const judge = (name: string, result: unknown) => {
      if (result === undefined) return problems.push(`${name} has no way to do this.`);
      const shape = outputProblem(contract, result);
      if (shape) return problems.push(`${name}'s result does not have the right shape. ${shape}`);
      for (const failure of policy(input as never, result as never)) problems.push(`${name}: ${failure}`);
    };
    judge(nameOf(row.sourceRoleId), source);
    judge(nameOf(row.targetRoleId), candidate);
    const differences = compareOutputs(contract, source, candidate);
    const serious = differences.filter((item) => item.kind !== "wording").length;
    if (serious) problems.push(`${serious} ${serious === 1 ? "result differs" : "results differ"} from ${nameOf(row.sourceRoleId)}'s in substance.`);

    const pins = await pinsOf(ctx, workspaceId, row, contract);
    const now = Date.now();
    const body = { fixture: fixture.key, fixtureRevision: fixture.revision, input: JSON.stringify(input), source: JSON.stringify(source ?? null), candidate: JSON.stringify(candidate ?? null), differences, problems };
    const evidence = { ...body, digest: await digestOf({ ...body, pins }), comparedBy: actor, comparedAt: now };
    const passed = problems.length === 0;
    await ctx.db.patch(row._id, { status: passed ? "passed" : "failed", pins, evidence, changedAt: now, ...(passed ? {} : { failure: problems[0] }) });
    return {
      receipt: { outcome: passed ? "passed" : "failed", problems },
      event: { action: passed ? "comparisonPassed" : "comparisonFailed", ...about(row), transferId: row._id, reason: row.reason, summary: passed ? `${nameOf(row.targetRoleId)} matched ${nameOf(row.sourceRoleId)} on ${what(row, contract)}. It still may not use it.` : `${nameOf(row.targetRoleId)} did not match ${nameOf(row.sourceRoleId)} on ${what(row, contract)}. Nothing changed.` },
    };
  });
}

/** A comparison counts for a day. */
export const EVIDENCE_MS = 24 * 60 * 60 * 1000;

/** What makes a passed comparison no longer good enough to act on. */
export async function staleness(ctx: Ctx, row: Transfer): Promise<string[]> {
  const contract = contractOf(row);
  const out: string[] = [];
  const pins = await pinsOf(ctx, row.workspaceId, row, contract);
  if (row.status !== "passed" || !row.evidence) return ["It has not passed a comparison."];
  if (pins.source !== row.pins.source || pins.target !== row.pins.target) out.push("One of the agents was changed since the comparison.");
  if (pins.skill !== row.pins.skill) out.push("The skill was changed since the comparison.");
  if (pins.owner !== row.pins.owner) out.push("The skill has a different owner since the comparison.");
  if (contract.comparison?.fixture.revision !== row.evidence.fixtureRevision) out.push("The test input was changed since the comparison.");
  if (Date.now() - row.evidence.comparedAt > EVIDENCE_MS) out.push("The comparison is more than a day old.");
  return [...out, ...(await proposalBlockers(ctx, row.workspaceId, row, row._id))];
}

/**
 * The change itself. Run as a transaction of its own inside the decision (engineeringOsLibrary.commit), so if any part
 * fails all of it is undone while the failure is still recorded.
 */
export async function applyTransfer(ctx: MutationCtx, row: Transfer, by: string, note: string) {
  const contract = contractOf(row);
  const now = Date.now();
  const owner = await ownerOf(ctx, row.workspaceId, contract);
  let ownerRevision: number | undefined;
  if (row.intent === "transfer") {
    ownerRevision = owner.revision + 1;
    const existing = await ctx.db.query("engineeringOsOwners").withIndex("by_skill", (q) => q.eq("workspaceId", row.workspaceId).eq("skillSlug", row.skillSlug).eq("version", row.version)).unique();
    const next = { ownerRoleId: row.targetRoleId, previousRoleId: owner.roleId, revision: ownerRevision, transferId: row._id, changedAt: now };
    if (existing) await ctx.db.patch(existing._id, next);
    else await ctx.db.insert("engineeringOsOwners", { workspaceId: row.workspaceId, skillSlug: row.skillSlug, version: row.version, ...next });
  }
  // The one permission a passed comparison and this decision give: to use this version, with no tools.
  if (!(await grantFor(ctx, row.workspaceId, row.targetRoleId, contract))) {
    await ctx.db.insert("engineeringOsGrants", { workspaceId: row.workspaceId, roleId: row.targetRoleId, skillSlug: row.skillSlug, version: row.version, state: "enabled", transferId: row._id, changedBy: by, changedAt: now });
  }
  await ctx.db.patch(row._id, { status: "committed", decision: { by, at: now, note }, changedAt: now, ...(ownerRevision ? { ownerRevision } : {}) });
}

export type CommitReceipt = { outcome: "committed"; intent: Transfer["intent"]; owner: string } | { outcome: "stale" } | { outcome: "failed"; problems: string[] };

export async function commitTransfer(ctx: MutationCtx, operation: Operation, transferId: Id<"engineeringOsTransfers">, request: { evidenceDigest: string; note: string }) {
  const note = cleanReason(request.note);
  return once<CommitReceipt>(ctx, operation, { commit: { transferId, ...request } }, async () => {
    const row = await ctx.db.get(transferId);
    if (!row || row.status !== "passed" || row.evidence?.digest !== request.evidenceDigest) return { receipt: { outcome: "stale" } };
    const contract = contractOf(row);
    const fail = async (problems: string[]) => {
      await ctx.db.patch(row._id, { status: "failed", failure: problems[0], changedAt: Date.now() });
      return { receipt: { outcome: "failed" as const, problems }, event: { action: "transferFailed", ...about(row), transferId, reason: note, summary: `${what(row, contract)} was not ${row.intent === "share" ? "shared" : "transferred"}. ${problems[0]}` } };
    };
    const problems = await staleness(ctx, row);
    if (problems.length) return fail(problems);
    try {
      await ctx.runMutation(internal.engineeringOsLibrary.commit, { transferId, by: operation.actor, note });
    } catch {
      return fail(["The change could not be saved, so all of it was undone."]);
    }
    const owner = nameOf((await ownerOf(ctx, row.workspaceId, contract)).roleId);
    return {
      receipt: { outcome: "committed", intent: row.intent, owner },
      event: { action: row.intent === "share" ? "shared" : "transferred", ...about(row), transferId, reason: note, summary: row.intent === "share" ? `${nameOf(row.targetRoleId)} may now use ${what(row, contract)}. ${owner} still owns it.` : `${nameOf(row.targetRoleId)} now owns ${what(row, contract)}. ${nameOf(row.sourceRoleId)} can still use it.` },
    };
  });
}

export type EndReceipt = { outcome: "cancelled" | "reversed"; owner: string } | { outcome: "stale" } | { outcome: "blocked"; blockers: string[] };

export async function cancelTransfer(ctx: MutationCtx, operation: Operation, transferId: Id<"engineeringOsTransfers">, given: string) {
  const reason = cleanReason(given);
  return once<EndReceipt>(ctx, operation, { cancel: transferId, reason }, async () => {
    const row = await ctx.db.get(transferId);
    if (!row || (row.status !== "candidate" && row.status !== "passed")) return { receipt: { outcome: "stale" } };
    await ctx.db.patch(row._id, { status: "cancelled", changedAt: Date.now() });
    const contract = contractOf(row);
    return { receipt: { outcome: "cancelled", owner: nameOf((await ownerOf(ctx, row.workspaceId, contract)).roleId) }, event: { action: "transferCancelled", ...about(row), transferId, reason, summary: `The ${row.intent} of ${what(row, contract)} to ${nameOf(row.targetRoleId)} was cancelled. Nothing changed.` } };
  });
}

/** What stops a finished transfer being reversed. Only the latest change of owner can be. */
export async function reversalBlockers(ctx: Ctx, row: Transfer): Promise<string[]> {
  if (row.status !== "committed") return ["It is not a finished transfer."];
  if (row.intent !== "transfer") return ["Sharing did not change the owner. End the other agent's use instead."];
  const owner = await ownerOf(ctx, row.workspaceId, contractOf(row));
  if (owner.revision !== row.ownerRevision || owner.roleId !== row.targetRoleId) return ["The owner has changed again since. Reversing this would undo that too."];
  const state = (await stateOf(ctx, row.workspaceId, subjectOf("agent", owner.previous!)!)).state;
  return state === "archived" || state === "deprecated" ? [`${nameOf(owner.previous!)} is ${state}, so it cannot own a skill.`] : [];
}

/** Gives ownership back. Nobody gains or loses the use of anything by it. */
export async function reverseTransfer(ctx: MutationCtx, operation: Operation, transferId: Id<"engineeringOsTransfers">, request: { expectedOwnerRevision: number; reason: string }) {
  const reason = cleanReason(request.reason);
  return once<EndReceipt>(ctx, operation, { reverse: { transferId, ...request } }, async () => {
    const row = await ctx.db.get(transferId);
    if (!row) return { receipt: { outcome: "stale" } };
    const blockers = await reversalBlockers(ctx, row);
    if (blockers.length) return { receipt: { outcome: "blocked", blockers } };
    const contract = contractOf(row);
    const owner = await ctx.db.query("engineeringOsOwners").withIndex("by_skill", (q) => q.eq("workspaceId", row.workspaceId).eq("skillSlug", row.skillSlug).eq("version", row.version)).unique();
    if (!owner || owner.revision !== request.expectedOwnerRevision) return { receipt: { outcome: "stale" } };
    const now = Date.now();
    await ctx.db.patch(owner._id, { ownerRoleId: owner.previousRoleId, previousRoleId: owner.ownerRoleId, revision: owner.revision + 1, changedAt: now });
    await ctx.db.patch(row._id, { status: "reversed", changedAt: now });
    const name = nameOf(owner.previousRoleId);
    return { receipt: { outcome: "reversed", owner: name }, event: { action: "transferReversed", ...about(row), transferId, reason, summary: `${name} owns ${what(row, contract)} again. Who may use it did not change.` } };
  });
}

export type RevokeReceipt = { outcome: "revoked"; name: string } | { outcome: "blocked"; blockers: string[] };

/** Ends one agent's use of one version. The owner and everyone else keep theirs. */
export async function revokeUse(ctx: MutationCtx, operation: Operation, request: { roleId: string; skillSlug: string; version: number; reason: string }) {
  const reason = cleanReason(request.reason);
  return once<RevokeReceipt>(ctx, operation, { revoke: request }, async () => {
    const contract = contractOf(request);
    const { workspaceId, actor } = operation;
    const role = findRole(REGISTRY, request.roleId);
    const grant = role.ok ? await grantFor(ctx, workspaceId, role.found.id, contract) : null;
    if (!role.ok || !grant || grant.state !== "enabled" || !(await bindingFor(ctx, workspaceId, REGISTRY, role.found.id, contract))) return { receipt: { outcome: "blocked", blockers: ["It does not use this version."] } };
    await ctx.db.patch(grant._id, { state: "disabled", changedBy: actor, changedAt: Date.now() });
    return { receipt: { outcome: "revoked", name: role.found.name }, event: { action: "useEnded", roleId: role.found.id, skillKey: skillKey(contract.slug, contract.version), reason, summary: `${role.found.name} may no longer use ${contract.name} version ${contract.version}.` } };
  });
}

/** The input an example is tried with. Null for a skill that has none. */
export function exampleInput(contract: SkillContract, clientId: string): unknown {
  if (contract.comparison) return contract.comparison.fixture.input(clientId);
  return contract.exampleOnly ? { ...(contract.examples.input as object), clientId } : null;
}
