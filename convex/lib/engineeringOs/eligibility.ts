/**
 * Whether a person may see a role's skill, ask for it, and have it run now. Three separate answers, worked out from
 * records on every call. It only reads: it starts no run, calls no model or provider, spends nothing and makes no
 * task. Anything it cannot establish is a no.
 */
import { v, type Infer } from "convex/values";

import { isAgentLive } from "../../catalog";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { dayKey } from "../caps";
import { daySpend, loadCaps } from "../capRows";
import { engineeringOsDecision, type Denial } from "./access";
import { inputProblem, type SkillContract } from "./contracts";
import { mayRun, queueTicket, ticketValidator, type DispatchDecision } from "./dispatch";
import { REGISTRY, findBinding, findContract, findRole, type Binding, type Registry, type RoleDefinition } from "./registry";

type Ctx = Pick<QueryCtx | MutationCtx, "db">;

/** Why a binding cannot run here now, whatever it is given. */
export type StandingReason = "planned" | "proposed_only" | "tools_not_granted" | "grant_missing" | "grant_disabled" | "agent_off" | "day_cap_reached" | "synthetic_workspace";

export type Reason =
  | Denial
  | StandingReason
  | "unknown_role"
  | "ambiguous_alias"
  | "unknown_skill"
  | "version_unavailable"
  | "not_bound"
  | "tool_not_allowed"
  | "invalid_payload"
  | "client_mismatch"
  | "approval_missing";

export type WorkRequest = {
  workspaceId: Id<"workspaces">;
  userId: string;
  roleId: string;
  skillSlug: string;
  version: number;
  /** The synthetic example the work is about. It decides the client: a payload that names another is refused. */
  fixtureId: Id<"engineeringOsFixtures">;
  payload: unknown;
  /** One tool to ask about. Naming a tool never adds it. */
  tool?: string;
};

export type Eligibility = {
  canView: boolean;
  canRequest: boolean;
  canExecute: boolean;
  /** The first thing in the way. Null only when it may run now. */
  reason: Reason | null;
  /** For an invalid payload: the field, never its contents. */
  problem?: string;
  /** Names this exact work: workspace, client, role, skill, version and payload. Only once the request is sound. */
  digest?: string;
};

export const MAX_PAYLOAD = 20_000;

/** The parts that do not depend on what is asked. Shown beside each skill on the page. */
export async function standingOf(ctx: Ctx, workspaceId: Id<"workspaces">, role: RoleDefinition, binding: Binding, contract: SkillContract): Promise<StandingReason | null> {
  if (contract.handler.kind === "none") return "planned";
  if (binding.basis === "proposed") return "proposed_only";
  // A role runs a skill with the tools its own binding lists. It never borrows the owner's.
  if (contract.tools.some((tool) => !binding.tools.includes(tool))) return "tools_not_granted";

  if (contract.handler.kind === "run" && role.agentSlug && binding.basis === "owner") {
    const agentSlug = role.agentSlug;
    const agent = await ctx.db
      .query("agents")
      .withIndex("by_slug", (q) => q.eq("slug", agentSlug))
      .first();
    const link = agent
      ? await ctx.db
          .query("workspaceAgents")
          .withIndex("by_workspace_agent", (q) => q.eq("workspaceId", workspaceId).eq("agentId", agent._id))
          .first()
      : null;
    if (!agent || agent.retired || !isAgentLive(agent) || !link || link.state === "off") return "agent_off";
    const caps = await loadCaps(ctx, workspaceId, agentSlug, contract.slug);
    if ((await daySpend(ctx, workspaceId, agentSlug, contract.slug, dayKey())) >= caps.maxCostCentsPerDay) return "day_cap_reached";
    return "synthetic_workspace";
  }

  const grants = await ctx.db
    .query("engineeringOsGrants")
    .withIndex("by_binding", (q) => q.eq("workspaceId", workspaceId).eq("roleId", role.id).eq("skillSlug", contract.slug).eq("version", contract.version))
    .take(2);
  // Two rows for one binding is not an answer.
  if (grants.length !== 1) return "grant_missing";
  if (grants[0].state !== "enabled") return "grant_disabled";
  // The one door to a run refuses a synthetic workspace (startRunFor, convex/runs.ts), and this page has no other kind.
  return contract.handler.kind === "run" ? "synthetic_workspace" : null;
}

/** The same value whatever order its fields came in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value).filter(([, inner]) => inner !== undefined);
    return `{${entries.sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, inner]) => `${JSON.stringify(key)}:${canonical(inner)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

async function digestOf(parts: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(parts)));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** An approval of Engineering OS work points here. `subjectId` is the digest, so another version or payload has none. */
export const WORK_SUBJECT = "engineeringOsWork";

async function approved(ctx: Ctx, workspaceId: Id<"workspaces">, clientId: Id<"clients">, digest: string): Promise<boolean> {
  const rows = await ctx.db
    .query("approvals")
    .withIndex("by_subject", (q) => q.eq("workspaceId", workspaceId).eq("subjectTable", WORK_SUBJECT).eq("subjectId", digest))
    .collect();
  const latest = rows.sort((a, b) => b.requestedAt - a.requestedAt)[0];
  return latest?.status === "approved" && latest.clientId === clientId && latest.usedByRun === undefined;
}

const no = (canView: boolean, canRequest: boolean, reason: Reason, problem?: string): Eligibility => ({ canView, canRequest, canExecute: false, reason, ...(problem ? { problem } : {}) });

/** `registry` is a parameter for tests only. Nothing a caller sends can choose one. */
export async function eligibilityOf(ctx: Ctx, request: WorkRequest, registry: Registry = REGISTRY): Promise<Eligibility> {
  const { workspaceId, userId, fixtureId } = request;
  const view = await engineeringOsDecision(ctx, { workspaceId, userId, action: "read", fixtureId });
  if (!view.ok) return no(false, false, view.reason);

  const role = findRole(registry, request.roleId);
  if (!role.ok) return no(true, false, role.reason);
  const contract = findContract(registry, request.skillSlug, request.version);
  if (!contract.ok) return no(true, false, contract.reason);
  const binding = findBinding(registry, role.found.id, request.skillSlug, request.version);
  if (!binding.ok) return no(true, false, binding.reason);
  if (request.tool !== undefined && !(binding.found.tools as readonly string[]).includes(request.tool)) return no(true, false, "tool_not_allowed");

  const asks = await engineeringOsDecision(ctx, { workspaceId, userId, action: "request", fixtureId });
  if (!asks.ok) return no(true, false, asks.reason);
  const problem = (JSON.stringify(request.payload) ?? "").length > MAX_PAYLOAD ? "The payload is too long." : inputProblem(contract.found, request.payload);
  if (problem) return no(true, false, "invalid_payload", problem);
  const fixture = (await ctx.db.get(fixtureId))!;
  const named = (request.payload as { clientId?: unknown }).clientId;
  if (named !== undefined && named !== fixture.clientId) return no(true, false, "client_mismatch");

  const digest = await digestOf({ workspaceId, clientId: fixture.clientId, roleId: role.found.id, skillSlug: contract.found.slug, version: contract.found.version, payload: request.payload });
  const wait = (reason: Reason): Eligibility => ({ canView: true, canRequest: true, canExecute: false, reason, digest });
  const standing = await standingOf(ctx, workspaceId, role.found, binding.found, contract.found);
  if (standing) return wait(standing);
  if (contract.found.approval === "beforeRun" && !(await approved(ctx, workspaceId, fixture.clientId, digest))) return wait("approval_missing");
  const runs = await engineeringOsDecision(ctx, { workspaceId, userId, action: "dispatch", fixtureId });
  if (!runs.ok) return wait(runs.reason);
  return { canView: true, canRequest: true, canExecute: true, reason: null, digest };
}

/** What queued work carries: Phase 03's ticket, the exact role, skill and version, and the digest. Never the permission itself. */
export const workTicketValidator = v.object({ ...ticketValidator.fields, roleId: v.string(), skillSlug: v.string(), version: v.number(), digest: v.string() });
export type WorkTicket = Infer<typeof workTicketValidator>;

export async function queueWork(ctx: Ctx, request: WorkRequest, registry: Registry = REGISTRY): Promise<{ ok: true; ticket: WorkTicket } | { ok: false; reason: Reason }> {
  const answer = await eligibilityOf(ctx, request, registry);
  if (!answer.canExecute) return { ok: false, reason: answer.reason! };
  const queued = await queueTicket(ctx, { workspaceId: request.workspaceId, userId: request.userId, fixtureId: request.fixtureId });
  if (!queued.ok) return queued;
  return { ok: true, ticket: { ...queued.ticket, roleId: request.roleId, skillSlug: request.skillSlug, version: request.version, digest: answer.digest! } };
}

/**
 * Asked again before the work and before every retry, in the same transaction as its effect. The version is the
 * ticket's: work queued on version 1 is never moved to version 2, and stops if version 1 is gone.
 */
export async function mayRunWork(ctx: Ctx, ticket: WorkTicket, payload: unknown, registry: Registry = REGISTRY): Promise<DispatchDecision | { run: false; reason: Reason | "work_changed" }> {
  const { roleId, skillSlug, version, digest, ...base } = ticket;
  const allowed = await mayRun(ctx, base);
  if (!allowed.run) return allowed;
  const answer = await eligibilityOf(ctx, { workspaceId: base.workspaceId, userId: base.userId, fixtureId: base.fixtureId, roleId, skillSlug, version, payload }, registry);
  if (answer.digest !== undefined && answer.digest !== digest) return { run: false, reason: "work_changed" };
  return answer.canExecute ? { run: true } : { run: false, reason: answer.reason! };
}
