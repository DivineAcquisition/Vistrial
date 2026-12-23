import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { clientOfAsset } from "./clients";

/**
 * The newest approved market reports about one business: a client's own when `clientId` is given, otherwise the
 * organization's own. Research done for one client never feeds work for another, or for the organization.
 */
export async function approvedReportsFor(ctx: Pick<QueryCtx, "db">, scope: { workspaceId: Id<"workspaces">; clientId?: Id<"clients"> }, count: number): Promise<Doc<"assets">[]> {
  const rows = await ctx.db
    .query("assets")
    .withIndex("by_workspace_kind_status", (q) => q.eq("workspaceId", scope.workspaceId).eq("kind", "marketReport").eq("status", "approved"))
    .order("desc")
    .take(200);
  const out: Doc<"assets">[] = [];
  for (const row of rows) {
    if (out.length === count) break;
    if ((await clientOfAsset(ctx as QueryCtx, row)) === scope.clientId) out.push(row);
  }
  return out;
}
