/**
 * Whether an agent, and one version of a skill, may do work in one organization (docs/engineering-os/agent-lifecycle.md).
 *
 * An organization with no row for an agent is untouched: nothing here applies and the product works as it always has.
 * Once there is a row, only "active" runs, and only work asked for since it last became so. This holds whether or not
 * Engineering OS is switched on: a row can stop work and can never allow any.
 */
import { v, type Infer } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { currentAgentSlug } from "../catalog";

type Reader = Pick<QueryCtx | MutationCtx, "db">;

export const lifecycleState = v.union(v.literal("available"), v.literal("experimental"), v.literal("active"), v.literal("archived"), v.literal("deprecated"));
export type LifecycleState = Infer<typeof lifecycleState>;
export const lifecycleKind = v.union(v.literal("agent"), v.literal("skill"));
export type LifecycleKind = Infer<typeof lifecycleKind>;

/** The revisions work was asked for under. A missing one, on work from before there were any, reads as 0. */
export const revisionsValidator = v.object({ agent: v.number(), skill: v.number() });
export type Revisions = Infer<typeof revisionsValidator>;

export type LifecycleStop =
  | { code: "agent_archived" | "agent_deprecated" | "agent_not_active" | "skill_archived" | "skill_deprecated" | "skill_not_active" }
  /** Asked for before the agent or skill was last archived, restored or changed. It is never picked up again. */
  | { code: "work_out_of_date" };

export const skillKey = (slug: string, version: number) => `${slug}@${version}`;

/** One subject's row, or null when nobody has ever changed it here. Two rows would be a fault, and stop everything. */
export async function lifecycleRow(ctx: Reader, workspaceId: Id<"workspaces">, kind: LifecycleKind, key: string): Promise<Doc<"agentLifecycles"> | null> {
  return ctx.db
    .query("agentLifecycles")
    .withIndex("by_subject", (q) => q.eq("workspaceId", workspaceId).eq("kind", kind).eq("key", kind === "agent" ? currentAgentSlug(key) : key))
    .unique();
}

export async function revisionsOf(ctx: Reader, workspaceId: Id<"workspaces">, agentSlug: string, skill?: { slug: string; version: number }): Promise<Revisions> {
  const agent = await lifecycleRow(ctx, workspaceId, "agent", agentSlug);
  const version = skill ? await lifecycleRow(ctx, workspaceId, "skill", skillKey(skill.slug, skill.version)) : null;
  return { agent: agent?.revision ?? 0, skill: version?.revision ?? 0 };
}

const stateStop = (kind: LifecycleKind, state: LifecycleState): LifecycleStop | null =>
  state === "active" ? null : state === "archived" ? { code: `${kind}_archived` } : state === "deprecated" ? { code: `${kind}_deprecated` } : { code: `${kind}_not_active` };

/**
 * What stops this work, or null. Ask when work is started (`asked` left out), and again, in the same transaction,
 * before each step or effect, with what the work carries: the revisions it was started under, or for older kinds of
 * work that carry none, the time it was asked for.
 */
export async function lifecycleStop(
  ctx: Reader,
  input: { workspaceId: Id<"workspaces">; agentSlug: string; skill?: { slug: string; version: number }; asked?: { revisions: Revisions | undefined } | { at: number } },
): Promise<LifecycleStop | null> {
  const rows: [LifecycleKind, Doc<"agentLifecycles"> | null][] = [
    ["agent", await lifecycleRow(ctx, input.workspaceId, "agent", input.agentSlug)],
    ["skill", input.skill ? await lifecycleRow(ctx, input.workspaceId, "skill", skillKey(input.skill.slug, input.skill.version)) : null],
  ];
  for (const [kind, row] of rows) {
    const stop = row ? stateStop(kind, row.state) : null;
    if (stop) return stop;
  }
  const asked = input.asked;
  if (!asked) return null;
  for (const [kind, row] of rows) {
    if (!row) continue;
    // In doubt (the same millisecond) the work is old.
    const old = "at" in asked ? asked.at <= row.changedAt : (asked.revisions?.[kind] ?? 0) !== row.revision;
    if (old) return { code: "work_out_of_date" };
  }
  return null;
}

const WORDS: Record<LifecycleStop["code"], string> = {
  agent_archived: "This agent is archived here, so it cannot start new work.",
  agent_deprecated: "This agent is no longer used here, so it cannot start new work.",
  agent_not_active: "This agent is not active here.",
  skill_archived: "This skill is archived here, so it cannot start new work.",
  skill_deprecated: "This skill is no longer used here, so it cannot start new work.",
  skill_not_active: "This skill is not active here.",
  work_out_of_date: "This was asked for before the agent was changed, so it will not run. Ask again.",
};
export const stopWords = (stop: LifecycleStop) => WORDS[stop.code];
