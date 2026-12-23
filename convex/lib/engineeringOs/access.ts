/**
 * Who may use Engineering OS. Every condition is read again on every call, from records: nothing a browser says
 * about its workspace, role or environment is used. The reason for a refusal is for tests and logs; a caller only
 * ever sees "Not found." (convex/engineeringOs.ts).
 *
 * It adds no permission of its own. Access is the grant the Vistrial team already uses (staff, enrolled by hand,
 * with a second factor, and a logged grant for one organization that ends), on top of ordinary membership.
 */
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { clientScopeFor } from "../clients";
import { backendEnvironment, type EnvironmentDenial } from "./environment";
import { FIXTURE_VERSION } from "./fixtures";

type Ctx = Pick<QueryCtx | MutationCtx, "db">;

/**
 * Each is asked for by name, so they can be given out separately later. Today a Platform Admin does everything. Support
 * staff help customers with their accounts, and nothing here is theirs to see (the owner's decision, 2026-12-23). archive: archive, retire or switch off. activate: make active or experimental.
 */
const EVERYTHING = ["read", "review", "request", "dispatch", "archive", "restore", "activate", "share", "transfer"] as const;
export type EngineeringOsAction = (typeof EVERYTHING)[number];
const MAY: Record<Doc<"staff">["role"], readonly EngineeringOsAction[]> = { platform_admin: EVERYTHING, service_team: [] };

export type Denial =
  | EnvironmentDenial
  | "workspace_missing"
  | "workspace_archived"
  | "workspace_not_synthetic"
  | "fixture_version"
  | "not_a_member"
  | "not_on_account"
  | "not_staff"
  | "no_open_grant"
  | "not_an_operator"
  | "record_not_here"
  | "client_not_visible"
  | "agents_paused"
  | "platform_halted";

export type Decision = { ok: true; grant: Doc<"staffAccessGrants">; operator: boolean } | { ok: false; reason: Denial };

const deny = (reason: Denial): Decision => ({ ok: false, reason });

export async function engineeringOsDecision(
  ctx: Ctx,
  input: { workspaceId: Id<"workspaces">; userId: string; action: EngineeringOsAction; fixtureId?: Id<"engineeringOsFixtures"> },
): Promise<Decision> {
  const environment = backendEnvironment();
  if (!environment.ok) return deny(environment.reason);

  const workspace = await ctx.db.get(input.workspaceId);
  if (!workspace) return deny("workspace_missing");
  if (workspace.status !== "active") return deny("workspace_archived");
  if (!workspace.synthetic) return deny("workspace_not_synthetic");
  if (workspace.synthetic.version !== FIXTURE_VERSION) return deny("fixture_version");

  const member = await ctx.db
    .query("members")
    .withIndex("by_workspace_user", (q) => q.eq("workspaceId", input.workspaceId).eq("userId", input.userId))
    .unique();
  if (!member?.active) return deny("not_a_member");
  const accountId = workspace.accountId;
  const onAccount = accountId
    ? await ctx.db
        .query("accountMembers")
        .withIndex("by_account_user", (q) => q.eq("accountId", accountId).eq("userId", input.userId))
        .unique()
    : null;
  if (!onAccount?.active) return deny("not_on_account");

  const staff = await ctx.db
    .query("staff")
    .withIndex("by_user", (q) => q.eq("userId", input.userId))
    .unique();
  if (!staff || !MAY[staff.role].length) return deny("not_staff");
  const now = Date.now();
  const grants = await ctx.db
    .query("staffAccessGrants")
    .withIndex("by_staff_workspace", (q) => q.eq("staffUserId", input.userId).eq("workspaceId", input.workspaceId))
    .order("desc")
    .take(50);
  const grant = grants.find((row) => row.revokedAt === undefined && row.startsAt <= now && row.expiresAt > now);
  if (!grant) return deny("no_open_grant");
  const operator = staff.role === "platform_admin";
  if (!MAY[staff.role].includes(input.action)) return deny("not_an_operator");

  if (input.fixtureId) {
    const fixture = await ctx.db.get(input.fixtureId);
    if (!fixture || fixture.workspaceId !== input.workspaceId) return deny("record_not_here");
    if (!(await clientScopeFor(ctx as QueryCtx, member)).sees(fixture.clientId)) return deny("client_not_visible");
  }

  // The stops that hold agent work hold this too. As everywhere else, they do not stop a person's own click.
  if (input.action === "dispatch") {
    const controls = await ctx.db
      .query("workspaceControls")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", input.workspaceId))
      .unique();
    if (controls?.agentsPaused) return deny("agents_paused");
    const platform = await ctx.db
      .query("platformControls")
      .withIndex("by_key", (q) => q.eq("key", "platform"))
      .unique();
    if (platform?.halted) return deny("platform_halted");
  }
  return { ok: true, grant, operator };
}
