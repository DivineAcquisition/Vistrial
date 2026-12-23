import { v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { staffMutation, staffQuery, openGrant } from "./lib/builders";
import { writeAudit } from "./lib/audit";
import { engineeringOsDecision } from "./lib/engineeringOs/access";
import { backendEnvironment } from "./lib/engineeringOs/environment";
import { notFound, userError } from "./lib/errors";
import { roleOf } from "./lib/roles";

const HOUR_MS = 60 * 60 * 1000;

/** Opens one organization to one person on the Vistrial team: with a reason, for 1 to 72 hours, and logged. The caller checks who is asking. */
async function createGrant(ctx: MutationCtx, staffUserId: string, args: { workspaceId: Id<"workspaces">; reason: string; hours: number }) {
  const workspace = await ctx.db.get(args.workspaceId);
  if (!workspace) notFound();
  const settings = await ctx.db
    .query("workspaceSettings")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
    .unique();
  if (settings?.serviceTeamAccess === false) throw userError("The owner has turned off service team access for this organization.");
  const reason = args.reason.trim();
  if (reason.length < 8) throw userError("A reason is required.");
  if (args.hours < 1 || args.hours > 72) throw userError("Choose a grant between 1 and 72 hours.");
  const now = Date.now();
  const grantId = await ctx.db.insert("staffAccessGrants", {
    staffUserId,
    workspaceId: args.workspaceId,
    reason,
    startsAt: now,
    expiresAt: now + args.hours * HOUR_MS,
  });
  await writeAudit(ctx, {
    workspaceId: args.workspaceId,
    actorType: "staff",
    actorId: staffUserId,
    action: "staff.grant_created",
    subject: grantId,
    count: args.hours,
  });
  return grantId;
}

export const listMine = staffQuery({
  args: {},
  handler: async (ctx) => {
    const grants = await ctx.db
      .query("staffAccessGrants")
      .withIndex("by_staff", (q) => q.eq("staffUserId", ctx.identity.subject))
      .take(50);
    const now = Date.now();
    return grants
      .filter((row) => row.revokedAt === undefined && row.expiresAt > now)
      .map((row) => ({ id: row._id, workspaceId: row.workspaceId, expiresAt: row.expiresAt }));
  },
});

export const grant = staffMutation({
  args: {
    workspaceId: v.id("workspaces"),
    reason: v.string(),
    hours: v.number(),
  },
  handler: (ctx, args) => createGrant(ctx, ctx.identity.subject, args),
});

export const enter = staffMutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { workspace, grant: open } = await openGrant(ctx, ctx.identity.subject, args.workspaceId);
    await writeAudit(ctx, {
      workspaceId: args.workspaceId,
      actorType: "staff",
      actorId: ctx.identity.subject,
      action: "staff.entered",
      subject: open._id,
    });
    return { id: workspace._id, name: workspace.name };
  },
});

/**
 * What admin.vistrial.io/admin/os opens with: the workspaces this person could work in, and until when each is open.
 * One that is not open yet is named, so they can ask for it. One they would be refused in for any other reason is left out.
 */
export const engineeringOsDesk = staffQuery({
  args: {},
  handler: async (ctx) => {
    // Support staff help customers with their accounts. This is not part of that.
    if (!backendEnvironment().ok || ctx.staff.role !== "platform_admin") notFound();
    const userId = ctx.identity.subject;
    const memberships = await ctx.db
      .query("members")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(200);
    const workspaces = [];
    for (const member of memberships) {
      const decision = await engineeringOsDecision(ctx, { workspaceId: member.workspaceId, userId, action: "read" });
      if (!decision.ok && decision.reason !== "no_open_grant") continue;
      const workspace = await ctx.db.get(member.workspaceId);
      if (!workspace) continue;
      workspaces.push({ workspaceId: workspace._id, name: workspace.name, role: roleOf(member.role), openUntil: decision.ok ? decision.grant.expiresAt : null });
    }
    workspaces.sort((a, b) => a.name.localeCompare(b.name));
    return { workspaces };
  },
});

/** Opens one of those workspaces to the person asking: the same grant as above, for these workspaces only. */
export const openEngineeringOs = staffMutation({
  args: { workspaceId: v.id("workspaces"), reason: v.string(), hours: v.number() },
  handler: async (ctx, args) => {
    const decision = await engineeringOsDecision(ctx, { workspaceId: args.workspaceId, userId: ctx.identity.subject, action: "read" });
    // Already open: a second press adds nothing to the log.
    if (decision.ok) return { opened: false };
    if (decision.reason !== "no_open_grant") notFound();
    await createGrant(ctx, ctx.identity.subject, args);
    return { opened: true };
  },
});
