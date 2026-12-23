/** One operation from one person happens once, and leaves one event. Asking again with the same id gives the same receipt. */
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { writeAudit } from "../audit";
import { userError } from "../errors";
import { digestOf } from "./digest";

export type EventInput = Pick<Doc<"engineeringOsEvents">, "action" | "summary" | "reason" | "roleId" | "skillKey" | "otherRoleId" | "transferId" | "engagementId" | "topic" | "ref" | "revision" | "audience">;
export type Operation = { workspaceId: Id<"workspaces">; actor: string; operationId: string };

export const REUSED_WORDS = "That request was already used for something else. Look at the preview again.";
const MAX_REASON = 500;

export function cleanReason(reason: string): string {
  const text = reason.replace(/\s+/g, " ").trim();
  if (text.length < 3) throw userError("Say why, in a few words.");
  if (text.length > MAX_REASON) throw userError("Keep the reason under 500 characters.");
  return text;
}

/**
 * Runs `work` and stores its receipt with the event, in one transaction. `work` returns no event when it changed
 * nothing (the preview was out of date, or something blocks it): that is not stored, so the person can look again.
 */
export async function once<R extends { outcome: string }>(ctx: MutationCtx, operation: Operation, request: unknown, work: () => Promise<{ receipt: R; event?: EventInput }>): Promise<R & { eventId: Id<"engineeringOsEvents"> | null }> {
  const { workspaceId, actor, operationId } = operation;
  if (!/^[\w-]{8,64}$/.test(operationId)) throw userError("That request has no usable id.");
  const requestDigest = await digestOf(request);
  const earlier = await ctx.db
    .query("engineeringOsEvents")
    .withIndex("by_operation", (q) => q.eq("workspaceId", workspaceId).eq("actor", actor).eq("operationId", operationId))
    .unique();
  if (earlier) {
    if (earlier.requestDigest !== requestDigest) throw userError(REUSED_WORDS);
    return { ...(JSON.parse(earlier.receipt) as R), eventId: earlier._id };
  }
  const { receipt, event } = await work();
  if (!event) return { ...receipt, eventId: null };
  const eventId = await ctx.db.insert("engineeringOsEvents", { ...event, workspaceId, actor, operationId, requestDigest, receipt: JSON.stringify(receipt), at: Date.now() });
  // The product's own audit log keeps ids and counts, never a reason.
  await writeAudit(ctx, { workspaceId, actorType: "user", actorId: actor, action: `engineeringOs.${event.action}`, subject: eventId });
  return { ...receipt, eventId };
}
