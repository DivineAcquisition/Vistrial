/**
 * Engineering OS, the internal page (docs/engineering-os/isolation.md). Development only and off by default. Each
 * function checks access for itself (lib/engineeringOs/access.ts); a hidden link or a refused page is never relied on.
 * Every refusal reads "Not found.", whatever the reason, so nothing here tells an outsider what exists.
 */
import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { hasSecondFactor } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { workspaceMutation, workspaceQuery, type MemberAccess } from "./lib/builders";
import { engineeringOsDecision, type EngineeringOsAction } from "./lib/engineeringOs/access";
import { eligibilityOf, standingOf } from "./lib/engineeringOs/eligibility";
import { capacityTargetCents } from "./lib/engineeringOs/fixtures";
import { REGISTRY, findContract, roleStatus } from "./lib/engineeringOs/registry";
import { notFound } from "./lib/errors";

type Ctx = (QueryCtx | MutationCtx) & MemberAccess;

/** The caller's access, or null. The second factor is on the session, so it is checked here, where there is one. */
async function accessOf(ctx: Ctx, action: EngineeringOsAction, fixtureId?: Id<"engineeringOsFixtures">) {
  if (!hasSecondFactor(ctx.identity)) return null;
  const decision = await engineeringOsDecision(ctx, { workspaceId: ctx.workspaceId, userId: ctx.identity.subject, action, ...(fixtureId ? { fixtureId } : {}) });
  return decision.ok ? decision : null;
}

/** Whether to show the way in. False for everyone else, with nothing about why. */
export const capability = workspaceQuery({
  args: {},
  handler: async (ctx): Promise<{ available: boolean }> => ({ available: (await accessOf(ctx, "read")) !== null }),
});

async function exampleView(ctx: Ctx, row: Doc<"engineeringOsFixtures">) {
  const client = await ctx.db.get(row.clientId);
  const reviewer = row.reviewedBy
    ? await ctx.db
        .query("members")
        .withIndex("by_workspace_user", (q) => q.eq("workspaceId", ctx.workspaceId).eq("userId", row.reviewedBy!))
        .unique()
    : null;
  const { engagement } = row;
  return {
    id: row._id,
    clientName: client?.name ?? "",
    statement: engagement.statement,
    sourcePlatform: engagement.sourcePlatform,
    inputs: { leads: engagement.leads, hoursNow: engagement.hoursNow, hoursTarget: engagement.hoursTarget, rateCents: engagement.rateCents, weeksPerYear: engagement.weeksPerYear },
    capacityTargetCents: capacityTargetCents(engagement),
    reports: engagement.reports,
    review: row.reviewedAt ? { at: row.reviewedAt, by: reviewer?.displayName ?? "A former member", you: row.reviewedBy === ctx.identity.subject } : null,
    version: row.version,
  };
}

/** The synthetic examples this person may see, and when their access ends. */
export const overview = workspaceQuery({
  args: {},
  handler: async (ctx) => {
    const access = await accessOf(ctx, "read");
    if (!access) notFound();
    // The client guard leaves out a client the member is not assigned to.
    const rows = await ctx.db
      .query("engineeringOsFixtures")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", ctx.workspaceId))
      .take(20);
    return {
      examples: await Promise.all(rows.map((row) => exampleView(ctx, row))),
      canReview: access.operator && ctx.role !== "viewer",
      /** The page clears itself then: time passing does not re-run a query. */
      accessEndsAt: access.grant.expiresAt,
    };
  },
});

/** Marks one example reviewed. Once: a second press keeps the first reviewer and time. Changes nothing else. */
export const markReviewed = workspaceMutation({
  args: { fixtureId: v.id("engineeringOsFixtures") },
  syntheticToo: true,
  handler: async (ctx, args) => {
    if (!(await accessOf(ctx, "review", args.fixtureId))) notFound();
    const row = await ctx.db.get(args.fixtureId);
    if (!row) notFound();
    if (row.reviewedAt) return { changed: false };
    await ctx.db.patch(row._id, { reviewedAt: Date.now(), reviewedBy: ctx.identity.subject });
    await writeAudit(ctx, { workspaceId: ctx.workspaceId, actorType: "user", actorId: ctx.identity.subject, action: "engineeringOs.reviewed", subject: row._id });
    return { changed: true };
  },
});

/**
 * The 14 roles, each with its skills, their versions, and what stops each from running here. Metadata only: no
 * prompt, tool list or stored setting. An operator also gets the reason code; anyone else only that it cannot run.
 */
export const registry = workspaceQuery({
  args: {},
  handler: async (ctx) => {
    const access = await accessOf(ctx, "read");
    if (!access) notFound();
    const roles = [];
    for (const role of REGISTRY.roles) {
      const skills = [];
      for (const binding of REGISTRY.bindings.filter((row) => row.roleId === role.id)) {
        const contract = findContract(REGISTRY, binding.skillSlug, binding.version);
        if (!contract.ok) continue;
        const reason = await standingOf(ctx, ctx.workspaceId, role, binding, contract.found);
        skills.push({ slug: binding.skillSlug, name: contract.found.name, version: binding.version, basis: binding.basis, example: contract.found.exampleOnly === true, available: reason === null, reason: access.operator ? reason : null });
      }
      roles.push({ id: role.id, name: role.name, group: role.group, job: role.job, limits: role.limits, phase: role.phase, status: roleStatus(REGISTRY, role), skills });
    }
    return { roles };
  },
});

/** Whether one exact piece of work could be asked for, and could run now. A query, so it cannot start, change or spend anything. */
export const eligibility = workspaceQuery({
  args: { roleId: v.string(), skillSlug: v.string(), version: v.number(), fixtureId: v.id("engineeringOsFixtures"), payload: v.any(), tool: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const access = await accessOf(ctx, "read", args.fixtureId);
    if (!access) notFound();
    const answer = await eligibilityOf(ctx, { ...args, workspaceId: ctx.workspaceId, userId: ctx.identity.subject });
    return access.operator ? answer : { canView: answer.canView, canRequest: false, canExecute: false, reason: null };
  },
});
