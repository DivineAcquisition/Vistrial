/**
 * What the access builders read from inside an action. Internal only: an action cannot open the database,
 * so `memberAction` asks here whether the caller belongs to the organization.
 */
import { v } from "convex/values";

import { internalQuery } from "./_generated/server";

/** The caller's stored role in this organization and whether it is archived, or null when they are not an active member of it. */
export const memberRole = internalQuery({
  args: { workspaceId: v.id("workspaces"), userId: v.string() },
  handler: async (ctx, args): Promise<{ role: string; archived: boolean; synthetic: boolean } | null> => {
    const workspace = await ctx.db.get(args.workspaceId);
    if (!workspace) return null;
    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_user", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", args.userId))
      .unique();
    return member?.active ? { role: member.role, archived: workspace.status === "archived", synthetic: workspace.synthetic !== undefined } : null;
  },
});
