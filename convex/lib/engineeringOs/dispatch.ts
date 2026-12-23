/**
 * The guard any later Engineering OS background work must pass, twice: when it is queued and again just before it
 * does anything. Nothing is scheduled in this phase and these functions change nothing. A ticket carries ids only,
 * never permission: the second check reads the person, workspace, grant and switch again, so a grant that was
 * revoked, or replaced by a new one, does not let old work through.
 */
import { v, type Infer } from "convex/values";

import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { engineeringOsDecision, type Denial } from "./access";

type Ctx = Pick<QueryCtx | MutationCtx, "db">;

export const ticketValidator = v.object({
  workspaceId: v.id("workspaces"),
  userId: v.string(),
  fixtureId: v.id("engineeringOsFixtures"),
  grantId: v.id("staffAccessGrants"),
  queuedAt: v.number(),
});
export type DispatchTicket = Infer<typeof ticketValidator>;

export type DispatchDecision = { run: true } | { run: false; reason: Denial | "grant_replaced" };

export async function queueTicket(
  ctx: Ctx,
  input: { workspaceId: Id<"workspaces">; userId: string; fixtureId: Id<"engineeringOsFixtures"> },
): Promise<{ ok: true; ticket: DispatchTicket } | { ok: false; reason: Denial }> {
  const decision = await engineeringOsDecision(ctx, { ...input, action: "dispatch" });
  if (!decision.ok) return decision;
  return { ok: true, ticket: { ...input, grantId: decision.grant._id, queuedAt: Date.now() } };
}

/** Call this first in the job, in the same transaction as its effect. */
export async function mayRun(ctx: Ctx, ticket: DispatchTicket): Promise<DispatchDecision> {
  const decision = await engineeringOsDecision(ctx, { workspaceId: ticket.workspaceId, userId: ticket.userId, fixtureId: ticket.fixtureId, action: "dispatch" });
  if (!decision.ok) return { run: false, reason: decision.reason };
  if (decision.grant._id !== ticket.grantId) return { run: false, reason: "grant_replaced" };
  return { run: true };
}
