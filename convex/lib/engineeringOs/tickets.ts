/** The shapes queued work carries. Apart from the checks that use them, so the schema can read them without loading those. */
import { v, type Infer } from "convex/values";

import { revisionsValidator } from "../agentLifecycle";

/** Phase 03: who asked, for what example, under which access grant. Ids only, never a permission. */
export const ticketValidator = v.object({
  workspaceId: v.id("workspaces"),
  userId: v.string(),
  fixtureId: v.id("engineeringOsFixtures"),
  grantId: v.id("staffAccessGrants"),
  queuedAt: v.number(),
});
export type DispatchTicket = Infer<typeof ticketValidator>;

/** With the exact role, skill and version, the digest, and the lifecycle revisions it was asked for under. */
export const workTicketValidator = v.object({ ...ticketValidator.fields, roleId: v.string(), skillSlug: v.string(), version: v.number(), digest: v.string(), lifecycle: revisionsValidator });
export type WorkTicket = Infer<typeof workTicketValidator>;
