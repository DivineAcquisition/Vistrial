/** The invented engagements a seed writes (convex/engineeringOsFixtures.ts). Two for Meridian that share nothing but the client, and one for its namesake elsewhere. */
import type { Doc, Id, TableNames } from "../../../_generated/dataModel";
import type { MutationCtx } from "../../../_generated/server";
import { latestSources } from "../director/guard";
import { disclosed, knownLinks, milestonesOf } from "./rules";
import type { LinkKind } from "./shapes";

type Add = <T extends TableNames>(table: T, id: Id<T>) => Promise<Id<T>>;
type Scope = { workspaceId: Id<"workspaces">; clientId: Id<"clients"> };

/** A person nobody can sign in as, to own the second engagement and to be waited on. */
export const TEAMMATE = { userId: "engineering-os-fixture|morgan", displayName: "Morgan Lee (fictional)" };

async function sales(ctx: MutationCtx, add: Add, scope: Scope, by: string, member: Id<"members">, now: number) {
  const project = async (title: string) => add("researchProjects", await ctx.db.insert("researchProjects", { ...scope, title, objective: "An invented record.", market: "", geography: "", competitors: [], platforms: ["customerData"], suppliedUrls: [], status: "draft", createdBy: by, createdAt: now, updatedAt: now }));
  const reviewId = await add("callReviews", await ctx.db.insert("callReviews", { ...scope, projectId: await project("Call review: Meridian"), leadName: "Priya Shah (fictional)", status: "ready", createdBy: by, createdAt: now, finishedAt: now }));
  const proposalId = await add("proposals", await ctx.db.insert("proposals", { ...scope, projectId: await project("Proposal: Meridian"), reviewId, leadName: "Priya Shah (fictional)", status: "ready", createdBy: by, createdAt: now, finishedAt: now }));
  const assetId = await add("assets", await ctx.db.insert("assets", { ...scope, kind: "proposal", title: "Weekly reporting proposal", status: "approved", currentVersion: 1, createdAt: now }));
  await add("assetVersions", await ctx.db.insert("assetVersions", { workspaceId: scope.workspaceId, assetId, version: 1, body: "An invented proposal.", createdBy: "person" }));
  const leadId = await add("leads", await ctx.db.insert("leads", { workspaceId: scope.workspaceId, ownerMemberId: member, source: "an introduction", createdAt: now }));
  return { reviewId, proposalId, assetId, leadId };
}

export async function plantEngagements(ctx: MutationCtx, add: Add, scope: Scope, people: { operator: { userId: string; memberId: Id<"members"> }; teammate: Id<"members"> }, now: number) {
  const { operator, teammate } = people;
  const by = operator.userId;
  const records = await sales(ctx, add, scope, by, operator.memberId, now);
  const make = async (row: Pick<Doc<"engagements">, "title" | "objective" | "stage" | "nextDecision" | "ownerMemberId" | "pricing">) => {
    const engagementId = await add("engagements", await ctx.db.insert("engagements", { ...scope, ...row, revision: 1, createdBy: by, createdAt: now, updatedAt: now }));
    await event(engagementId, "engagementCreated", "engagement", `${row.title} was created.`, row.objective);
    return engagementId;
  };
  const event = async (engagementId: Id<"engagements">, action: string, topic: "engagement" | "evidence" | "delivery" | "client", summary: string, reason: string, audience: "internal" | "client" = "internal") => {
    const operationId = `seed-${action}-${summary.length}-${engagementId}`.slice(0, 64);
    await add("engineeringOsEvents", await ctx.db.insert("engineeringOsEvents", { workspaceId: scope.workspaceId, at: now, actor: by, action, topic, audience, engagementId, summary, reason, operationId, requestDigest: operationId, receipt: "{}" }));
  };

  const weekly = await make({ title: "Weekly reporting", objective: "Each team lead reviews a draft in 1 hour, instead of spending 5 hours writing the Friday report.", stage: "scoping", nextDecision: "Ask whether the client wants to test a draft on 1 historical report.", ownerMemberId: operator.memberId, pricing: { priceCents: 1_000_000, directCostCents: 250_000, by, at: now } });
  const link = async (kind: LinkKind, ref: string, version?: number) => add("engagementLinks", await ctx.db.insert("engagementLinks", { ...scope, engagementId: weekly, kind, ref, ...(version ? { version } : {}), state: "linked", addedBy: by, addedAt: now }));
  await link("callReview", records.reviewId);
  await link("proposal", records.proposalId);
  await link("assetVersion", records.assetId, 1);
  const sources: Record<string, Id<"engagementLinks">> = {};
  // The second copy of Lead 1's report is left out: one report is linked once.
  for (const row of await latestSources(ctx, scope)) if (row.key !== "report-2") sources[row.key] = await link("source", row.key, row.revision);
  await event(weekly, "evidenceLinked", "evidence", "The first conversation, the reports and the sales records were linked.", "They are about this client.");
  const milestoneId = await add("engagementMilestones", await ctx.db.insert("engagementMilestones", {
    ...scope,
    engagementId: weekly,
    title: "Validate the first draft",
    deliverable: "1 draft for each unique report, checked by a manager.",
    ownerMemberId: operator.memberId,
    status: "open",
    blocker: { reason: "The manager said no to sending Lead 3's report.", ownerMemberId: teammate, since: now },
    dependsOn: [],
    criteria: [
      { key: "drafts", condition: "There is 1 draft for each unique report.", required: true, evidence: [sources["report-1"], sources["report-3"], sources["report-4"]] },
      { key: "dates", condition: "A report with no deadline is marked as having none.", required: true, evidence: [sources["report-3"]] },
      { key: "manager", condition: "A manager reviewed each draft before it was released.", required: true, evidence: [sources["decision-1"]] },
    ],
    acceptances: [],
    revision: 1,
    createdBy: by,
    createdAt: now,
  }));
  await event(weekly, "milestoneBlocked", "delivery", "Validate the first draft is held up: the manager said no to sending Lead 3's report.", "The client may not receive it.");
  // One line approved for the client and one still waiting, to show the difference.
  const engagement = (await ctx.db.get(weekly))!;
  const member = (await ctx.db.get(operator.memberId))!;
  const links = await knownLinks(ctx, engagement, member);
  const milestones = await milestonesOf(ctx, engagement);
  for (const [subject, words, state] of [
    [{ kind: "milestone", id: milestoneId }, "We are checking the first drafts with your managers.", "approved"],
    [{ kind: "price" }, "", "waiting"],
  ] as const) {
    const now_ = (await disclosed(engagement, subject, milestones, links))!;
    await add("engagementDisclosures", await ctx.db.insert("engagementDisclosures", { ...scope, engagementId: weekly, subject, words: now_.fixed ?? words, digest: now_.digest, state, askedBy: by, askedAt: now, ...(state === "approved" ? { decidedBy: by, decidedAt: now } : {}) }));
  }
  await event(weekly, "disclosureApproved", "client", "The line about “Validate the first draft” may be shown to the client. It has not been sent.", "It says nothing private.", "client");

  const followUp = await make({ title: "Proposal follow-up", objective: "Every unanswered proposal gets a decision.", stage: "discovery", nextDecision: "Agree how long a proposal may wait before someone asks.", ownerMemberId: teammate });
  await add("engagementMilestones", await ctx.db.insert("engagementMilestones", { ...scope, engagementId: followUp, title: "Review unanswered proposals", deliverable: "A list of open proposals, each with an owner and a next step.", ownerMemberId: teammate, status: "open", dependsOn: [], criteria: [{ key: "owned", condition: "Each unanswered proposal has an owner and a next step.", required: true, evidence: [] }], acceptances: [], revision: 1, createdBy: by, createdAt: now }));
}

/** A client of the same name in the other workspace, with an engagement of the same title. Nothing connects the two. */
export async function plantNamesake(ctx: MutationCtx, add: Add, workspaceId: Id<"workspaces">, name: string, person: { userId: string; memberId: Id<"members"> }, now: number) {
  const clientId = await add("clients", await ctx.db.insert("clients", { workspaceId, type: "business", name, normalizedName: name.toLowerCase(), status: "active", createdBy: "engineeringOs", createdAt: now, updatedAt: now }));
  await add("clientAssignments", await ctx.db.insert("clientAssignments", { workspaceId, clientId, memberId: person.memberId, assignedBy: "engineeringOs", assignedAt: now }));
  await add("engagements", await ctx.db.insert("engagements", { workspaceId, clientId, title: "Weekly reporting", objective: "Another client of the same name. Nobody in the first workspace may read this.", ownerMemberId: person.memberId, stage: "discovery", nextDecision: "Nothing yet.", revision: 1, createdBy: person.userId, createdAt: now, updatedAt: now }));
}
