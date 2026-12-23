/** What an engagement and its milestones may become, and what that takes. Worked out from records each time it is asked. */
import type { Doc, Id } from "../../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../../_generated/server";
import { clientScopeFor } from "../../clients";
import { digestOf } from "../digest";
import { activeLinks, resolve, type Engagement, type Link, type Resolved } from "./links";
import type { Criterion, DisclosureSubject, Stage } from "./shapes";

type Ctx = QueryCtx | MutationCtx;
export type Milestone = Doc<"engagementMilestones">;
export type Known = { link: Link; found: Resolved | null };

/** Every active link with the record behind it, as this member may see it. */
export async function knownLinks(ctx: Ctx, engagement: Engagement, member: Doc<"members">): Promise<Known[]> {
  return Promise.all((await activeLinks(ctx, engagement)).map(async (link) => ({ link, found: await resolve(ctx, engagement, member, link.kind, link.ref, link.version) })));
}

export const milestonesOf = (ctx: Ctx, engagement: Pick<Engagement, "_id" | "workspaceId">): Promise<Milestone[]> =>
  ctx.db.query("engagementMilestones").withIndex("by_engagement", (q) => q.eq("workspaceId", engagement.workspaceId).eq("engagementId", engagement._id)).collect();

/** The exact condition and evidence a reviewer judges. A new version of the evidence, or an unlinked item, is another thing. */
export function digestOfCriterion(row: Criterion, links: readonly Known[]) {
  return digestOf({
    condition: row.condition,
    required: row.required,
    evidence: row.evidence.map((id) => {
      const known = links.find((item) => item.link._id === id);
      return known?.found ? [known.link.kind, known.link.ref, known.link.version ?? null, known.found.newest, known.found.flag] : [id, "gone"];
    }),
  });
}

export type CriterionStop = "no_evidence" | "evidence_gone" | "evidence_changed" | "evidence_denied";

/** Why a criterion cannot be called met. A manager's no is a no, whoever is looking at it now. */
export function criterionStop(row: Criterion, links: readonly Known[]): CriterionStop | null {
  if (!row.evidence.length) return "no_evidence";
  const known = row.evidence.map((id) => links.find((item) => item.link._id === id));
  if (known.some((item) => !item?.found)) return "evidence_gone";
  if (known.some((item) => item!.found!.flag === "denied")) return "evidence_denied";
  // A newer version exists than the one linked: the reviewer would be judging something old.
  return known.some((item) => item!.found!.version !== item!.found!.newest) ? "evidence_changed" : null;
}

export type ReviewState = "waiting" | "met" | "rejected" | "stale";
export async function reviewState(row: Criterion, links: readonly Known[]): Promise<ReviewState> {
  if (!row.review) return "waiting";
  return row.review.digest === (await digestOfCriterion(row, links)) ? row.review.result : "stale";
}

export type AcceptStop = "already_accepted" | "milestone_blocked" | "waits_for_another" | "criteria_open" | CriterionStop;

/** Everything between a milestone and being accepted. Empty when a reviewer may accept it. */
export async function acceptStops(milestone: Milestone, all: readonly Milestone[], links: readonly Known[]): Promise<AcceptStop[]> {
  if (milestone.status === "accepted") return ["already_accepted"];
  const out = new Set<AcceptStop>();
  if (milestone.blocker) out.add("milestone_blocked");
  if (milestone.dependsOn.some((id) => all.find((row) => row._id === id)?.status !== "accepted")) out.add("waits_for_another");
  const required = milestone.criteria.filter((row) => row.required);
  if (!required.length) out.add("criteria_open");
  for (const row of required) {
    const stop = criterionStop(row, links);
    if (stop) out.add(stop);
    if ((await reviewState(row, links)) !== "met") out.add("criteria_open");
  }
  return [...out];
}

const NEXT: Record<Stage, readonly Stage[]> = {
  discovery: ["scoping", "archived"],
  scoping: ["discovery", "delivery", "archived"],
  delivery: ["scoping", "completed", "archived"],
  completed: ["delivery", "archived"],
  archived: [],
};
/** An archived one goes back to where it was, and nowhere else. */
export const nextStages = (engagement: Engagement): readonly Stage[] => (engagement.stage === "archived" ? [engagement.archivedFrom ?? "discovery"] : NEXT[engagement.stage]);

export type StageStop = "not_a_step" | "no_accepted_proposal" | "milestones_open" | "client_archived";

export async function stageStop(ctx: Ctx, engagement: Engagement, to: Stage, links: readonly Known[]): Promise<StageStop | null> {
  if (!nextStages(engagement).includes(to)) return "not_a_step";
  if (to !== "archived" && (await ctx.db.get(engagement.clientId))?.status !== "active") return "client_archived";
  // The client's own acceptance of a linked proposal. Our approving a price or a draft does not stand in for it.
  if (to === "delivery" && engagement.stage !== "completed" && engagement.stage !== "archived" && !links.some((row) => row.link.kind === "proposal" && row.found?.flag === "accepted")) return "no_accepted_proposal";
  if (to === "completed") {
    const all = await milestonesOf(ctx, engagement);
    if (!all.length || all.some((row) => row.status !== "accepted")) return "milestones_open";
  }
  return null;
}

/** Why nothing in it may be changed now. */
export async function closedStop(ctx: Ctx, engagement: Engagement): Promise<"engagement_closed" | "client_archived" | null> {
  if (engagement.stage === "archived" || engagement.stage === "completed") return "engagement_closed";
  return (await ctx.db.get(engagement.clientId))?.status === "active" ? null : "client_archived";
}

/** Someone here, now, who may see this client. Being named the owner gives them nothing more. */
export async function mayOwn(ctx: Ctx, engagement: Pick<Engagement, "workspaceId" | "clientId">, memberId: string): Promise<Doc<"members"> | null> {
  const id = ctx.db.normalizeId("members", memberId);
  const member = id ? await ctx.db.get(id) : null;
  if (!member || member.workspaceId !== engagement.workspaceId || !member.active) return null;
  return (await clientScopeFor(ctx as QueryCtx, member)).sees(engagement.clientId) ? member : null;
}

export async function owners(ctx: Ctx, engagement: Pick<Engagement, "workspaceId" | "clientId">) {
  const members = await ctx.db.query("members").withIndex("by_workspace", (q) => q.eq("workspaceId", engagement.workspaceId)).take(200);
  const out: { id: Id<"members">; name: string }[] = [];
  for (const row of members) if (await mayOwn(ctx, engagement, row._id)) out.push({ id: row._id, name: row.displayName });
  return out;
}

const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;

/** What stands behind a line for the client, and a digest of it. Null when it is gone or may not be shown. A price brings no cost with it. */
export async function disclosed(engagement: Engagement, subject: DisclosureSubject, milestones: readonly Milestone[], links: readonly Known[]): Promise<{ name: string; /** Words the server writes itself, where a person's could say too much. */ fixed: string | null; digest: string } | null> {
  if (subject.kind === "outcome") return { name: "What we agreed to pursue", fixed: null, digest: await digestOf({ objective: engagement.objective }) };
  if (subject.kind === "price") return engagement.pricing ? { name: "Price", fixed: dollars(engagement.pricing.priceCents), digest: await digestOf({ priceCents: engagement.pricing.priceCents }) } : null;
  if (subject.kind === "milestone") {
    const row = milestones.find((item) => item._id === subject.id);
    return row ? { name: row.title, fixed: null, digest: await digestOf({ title: row.title, deliverable: row.deliverable, due: row.due ?? null, status: row.status }) } : null;
  }
  const known = links.find((item) => item.link._id === subject.id);
  if (!known?.found || known.link.kind !== "assetVersion" || known.found.flag !== "approved") return null;
  return { name: known.found.title, fixed: `Version ${known.link.version}`, digest: await digestOf({ ref: known.link.ref, version: known.link.version, newest: known.found.newest }) };
}
