import { v } from "convex/values";

import { internalMutation } from "./_generated/server";
import { writeAudit } from "./lib/audit";
import { userError } from "./lib/errors";

async function revokeGrants(ctx: { db: import("./_generated/server").MutationCtx["db"] }, userId: string) {
  const grants = await ctx.db
    .query("staffAccessGrants")
    .withIndex("by_staff", (q) => q.eq("staffUserId", userId))
    .take(100);
  const now = Date.now();
  for (const grant of grants) {
    if (grant.revokedAt === undefined) await ctx.db.patch(grant._id, { revokedAt: now });
  }
}

export const enroll = internalMutation({
  args: {
    userId: v.string(),
    role: v.union(v.literal("platform_admin"), v.literal("service_team")),
  },
  handler: async (ctx, args) => {
    const userId = args.userId.trim();
    if (!userId) throw userError("Not found.", "not_found");
    const existing = await ctx.db
      .query("staff")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (existing) throw userError("Already enrolled.");
    const staffId = await ctx.db.insert("staff", { userId, role: args.role });
    await writeAudit(ctx, {
      actorType: "system",
      actorId: "system",
      action: "staff.enrolled",
      subject: staffId,
    });
    return staffId;
  },
});

/** The owner's own account on the live sign-in. An id, not a secret: it opens nothing without that account's password. */
export const OWNER_USER_ID = "user_3LINiALU3O6OsEytemCg8p0QAou";

/**
 * Makes the owner a Platform Admin, once per deployment, without anyone running a function by hand (the owner's request,
 * 2026-12-24). It remembers that it has, so a later `remove` or `rotate` stands and is never undone. Internal: no client
 * can call it, and it takes no argument that could name somebody else.
 */
export const ensureOwner = internalMutation({
  args: {},
  handler: async (ctx) => {
    const controls = await ctx.db
      .query("platformControls")
      .withIndex("by_key", (q) => q.eq("key", "platform"))
      .unique();
    if (controls?.ownerEnrolledAt !== undefined) return { enrolled: false };
    const existing = await ctx.db
      .query("staff")
      .withIndex("by_user", (q) => q.eq("userId", OWNER_USER_ID))
      .unique();
    if (existing?.role !== "platform_admin") {
      if (existing) await ctx.db.patch(existing._id, { role: "platform_admin" });
      const staffId = existing?._id ?? (await ctx.db.insert("staff", { userId: OWNER_USER_ID, role: "platform_admin" }));
      await writeAudit(ctx, { actorType: "system", actorId: "system", action: "staff.enrolled", subject: staffId });
    }
    const now = Date.now();
    if (controls) await ctx.db.patch(controls._id, { ownerEnrolledAt: now });
    else await ctx.db.insert("platformControls", { key: "platform", halted: false, ownerEnrolledAt: now });
    return { enrolled: true };
  },
});

export const remove = internalMutation({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const userId = args.userId.trim();
    const existing = await ctx.db
      .query("staff")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (!existing) throw userError("Not found.", "not_found");
    await revokeGrants(ctx, userId);
    await ctx.db.delete(existing._id);
    await writeAudit(ctx, {
      actorType: "system",
      actorId: "system",
      action: "staff.removed",
      subject: existing._id,
    });
    return null;
  },
});

export const rotate = internalMutation({
  args: {
    fromUserId: v.string(),
    toUserId: v.string(),
    role: v.union(v.literal("platform_admin"), v.literal("service_team")),
  },
  handler: async (ctx, args) => {
    const fromUserId = args.fromUserId.trim();
    const toUserId = args.toUserId.trim();
    if (!fromUserId || !toUserId || fromUserId === toUserId) throw userError("Not found.", "not_found");
    const from = await ctx.db
      .query("staff")
      .withIndex("by_user", (q) => q.eq("userId", fromUserId))
      .unique();
    if (!from) throw userError("Not found.", "not_found");
    const already = await ctx.db
      .query("staff")
      .withIndex("by_user", (q) => q.eq("userId", toUserId))
      .unique();
    if (already) throw userError("Already enrolled.");
    await revokeGrants(ctx, fromUserId);
    await ctx.db.delete(from._id);
    await writeAudit(ctx, {
      actorType: "system",
      actorId: "system",
      action: "staff.removed",
      subject: from._id,
    });
    const staffId = await ctx.db.insert("staff", { userId: toUserId, role: args.role });
    await writeAudit(ctx, {
      actorType: "system",
      actorId: "system",
      action: "staff.enrolled",
      subject: staffId,
    });
    return staffId;
  },
});
