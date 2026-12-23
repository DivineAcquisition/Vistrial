/**
 * What an engagement may be linked to, checked from the records each time (docs/engineering-os/engagements.md). A link is a
 * pointer: the record keeps its own owner, client, history and rules, and one that can no longer be read shows nothing.
 *
 * `projectId` on a call review or a proposal is a research project, here as everywhere. It is followed, never reused.
 */
import type { Doc, Id } from "../../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../../_generated/server";
import { canSeeLead } from "../../canSeeLead";
import { clientOfAsset } from "../../clients";
import { reportPrint } from "../director/shapes";
import type { LinkKind } from "./shapes";

type Ctx = QueryCtx | MutationCtx;
export type Engagement = Doc<"engagements">;
export type Link = Doc<"engagementLinks">;

export type Resolved = {
  title: string;
  detail: string;
  /** Which client the record itself says it is about. "nobody" when it has no way to say. */
  client: Id<"clients"> | "organization" | "nobody";
  /** Null for a record without versions. */
  version: number | null;
  newest: number | null;
  at: number;
  /** The one thing about it that decides something: no deadline, a manager's no, the client's yes, or our own approval of a document. */
  flag: "missingDate" | "denied" | "accepted" | "approved" | null;
};

export const activeLinks = (ctx: Ctx, engagement: Pick<Engagement, "_id" | "workspaceId">): Promise<Link[]> =>
  ctx.db.query("engagementLinks").withIndex("by_engagement", (q) => q.eq("workspaceId", engagement.workspaceId).eq("engagementId", engagement._id).eq("state", "linked")).collect();

const clientOr = (clientId: Id<"clients"> | undefined): Resolved["client"] => clientId ?? "organization";

/** The project behind a review or proposal, when it is one of ours and agrees about the client. */
async function projectAgrees(ctx: Ctx, row: Pick<Doc<"callReviews">, "workspaceId" | "projectId" | "clientId">) {
  const project = await ctx.db.get(row.projectId);
  return project !== null && project.workspaceId === row.workspaceId && project.clientId === row.clientId;
}

async function sourceRows(ctx: Ctx, scope: Pick<Engagement, "workspaceId" | "clientId">, key: string) {
  return ctx.db.query("engineeringOsSources").withIndex("by_key", (q) => q.eq("workspaceId", scope.workspaceId).eq("clientId", scope.clientId).eq("key", key)).collect();
}

/** Whether a synthetic decision says no. The newest revision decides, whatever an older one said. */
const denies = (row: Doc<"engineeringOsSources">) => row.kind === "decision" && row.parts.some((part) => /^denied\b/i.test(part.text ?? ""));

/**
 * The record a link names, as the caller may see it: `ctx.db` leaves out clients they are not assigned to. Null when it is not
 * there, not theirs to see, or does not hold together.
 */
export async function resolve(ctx: Ctx, scope: Pick<Engagement, "workspaceId" | "clientId">, member: Doc<"members">, kind: LinkKind, ref: string, version?: number): Promise<Resolved | null> {
  const here = <T extends { workspaceId: Id<"workspaces"> }>(row: T | null): T | null => (row && row.workspaceId === scope.workspaceId ? row : null);
  if (kind === "lead") {
    const id = ctx.db.normalizeId("leads", ref);
    const lead = here(id ? await ctx.db.get(id) : null);
    if (!lead || !canSeeLead(member, lead)) return null;
    const person = lead.personId ? await ctx.db.get(lead.personId) : null;
    return { title: person?.displayName ?? "A lead with no name", detail: lead.source ? `Lead from ${lead.source}` : "Lead", client: "nobody", version: null, newest: null, at: lead.createdAt, flag: null };
  }
  if (kind === "callReview") {
    const id = ctx.db.normalizeId("callReviews", ref);
    const row = here(id ? await ctx.db.get(id) : null);
    if (!row || !(await projectAgrees(ctx, row))) return null;
    return { title: `Call review: ${row.leadName}`, detail: row.status === "ready" ? "Finished" : row.status === "failed" ? "It failed" : "Still running", client: clientOr(row.clientId), version: null, newest: null, at: row.createdAt, flag: null };
  }
  if (kind === "proposal") {
    const id = ctx.db.normalizeId("proposals", ref);
    const row = here(id ? await ctx.db.get(id) : null);
    const review = row ? here(await ctx.db.get(row.reviewId)) : null;
    if (!row || !review || review.clientId !== row.clientId || !(await projectAgrees(ctx, row)) || !(await projectAgrees(ctx, review))) return null;
    const accepted = row.acceptedAt !== undefined;
    return { title: `Proposal: ${row.leadName}`, detail: accepted ? `Accepted by ${row.acceptedName ?? "the client"}${row.acceptedVersion ? `, version ${row.acceptedVersion}` : ""}` : "Not accepted by the client", client: clientOr(row.clientId), version: null, newest: null, at: row.createdAt, flag: accepted ? "accepted" : null };
  }
  if (kind === "assetVersion") {
    const id = ctx.db.normalizeId("assets", ref);
    const asset = here(id ? await ctx.db.get(id) : null);
    if (!asset || version === undefined) return null;
    const made = (await ctx.db.query("assetVersions").withIndex("by_workspace_asset", (q) => q.eq("workspaceId", scope.workspaceId).eq("assetId", asset._id)).collect()).find((row) => row.version === version);
    if (!made) return null;
    const approved = asset.status === "approved" && asset.currentVersion === version;
    return { title: asset.title, detail: approved ? "Document, approved inside the team" : "Document, not approved as it is now", client: clientOr(await clientOfAsset(ctx, asset)), version, newest: asset.currentVersion, at: made._creationTime, flag: approved ? "approved" : null };
  }
  if (kind === "brief") {
    const id = ctx.db.normalizeId("engineeringOsPlans", ref);
    const plan = here(id ? await ctx.db.get(id) : null);
    const run = plan ? await ctx.db.query("engineeringOsRuns").withIndex("by_plan", (q) => q.eq("workspaceId", scope.workspaceId).eq("plan", plan._id)).unique() : null;
    const made = run?.brief ? await ctx.db.get(run.brief) : null;
    // The whole line back: this attempt, of this run, of this plan, exactly as it was reviewed.
    if (!plan || !run || !made || made.run !== run._id || made.state !== "succeeded" || run.planDigest !== plan.digest || run.clientId !== plan.clientId) return null;
    return { title: "Director's discovery brief", detail: "Internal, from a simulation", client: plan.clientId, version: plan.revision, newest: plan.revision, at: made.finishedAt ?? run.changedAt, flag: null };
  }
  if (kind === "source") {
    const rows = await sourceRows(ctx, scope, ref);
    const row = rows.find((item) => item.revision === version);
    const newest = rows.reduce((most, item) => Math.max(most, item.revision), 0);
    if (!row) return null;
    const latest = rows.find((item) => item.revision === newest)!;
    const missing = latest.kind === "report" && latest.parts.some((part) => part.id === "due" && part.text === null);
    return { title: row.title, detail: SOURCE[row.kind], client: row.clientId, version: row.revision, newest, at: row.createdAt, flag: denies(latest) ? "denied" : missing ? "missingDate" : null };
  }
  const id = ctx.db.normalizeId("engagementFiles", ref);
  const file = here(id ? await ctx.db.get(id) : null);
  return file ? { title: file.name, detail: `Attachment, ${Math.max(1, Math.round(file.bytes / 1000))} KB`, client: file.clientId, version: null, newest: null, at: file.createdAt, flag: null } : null;
}
const SOURCE: Record<Doc<"engineeringOsSources">["kind"], string> = { note: "Notes", report: "A report they sent", review: "What was agreed", decision: "A manager's decision" };

/** Kinds that belong to one engagement at a time. A lead or a synthetic source may serve several of the same client. */
const ONE_HOME: ReadonlySet<LinkKind> = new Set(["callReview", "proposal", "brief", "assetVersion", "attachment"]);

export type LinkStop = "not_found" | "organization_only" | "another_client" | "needs_mapping" | "linked_elsewhere" | "review_not_linked" | "not_approved" | "not_finished" | "made_for_another";

/**
 * Whether this record may be linked here, and if not, why. One that says it is another client's is always refused. One that
 * says nothing about a client needs a person's reason. The organization's own work is never turned into a client's.
 */
export async function linkStop(ctx: Ctx, engagement: Engagement, member: Doc<"members">, input: { kind: LinkKind; ref: string; version?: number; mapping?: string }): Promise<{ stop: LinkStop | null; found: Resolved | null; existing: Link | null }> {
  const found = await resolve(ctx, engagement, member, input.kind, input.ref, input.version);
  const no = (stop: LinkStop) => ({ stop, found, existing: null });
  if (!found) return no("not_found");
  if (found.client === "organization") return no("organization_only");
  if (found.client !== "nobody" && found.client !== engagement.clientId) return no("another_client");
  const links = await activeLinks(ctx, engagement);
  const same = links.find((row) => row.kind === input.kind && row.ref === input.ref && row.version === input.version);
  if (same) return { stop: null, found, existing: same };

  const elsewhere = (await ctx.db.query("engagementLinks").withIndex("by_ref", (q) => q.eq("workspaceId", engagement.workspaceId).eq("kind", input.kind).eq("ref", input.ref)).collect()).filter((row) => row.state === "linked" && row.engagementId !== engagement._id);
  if (elsewhere.some((row) => row.clientId !== engagement.clientId)) return no("another_client");
  if (ONE_HOME.has(input.kind) && elsewhere.length) return no("linked_elsewhere");
  if (found.client === "nobody" && !input.mapping) return no("needs_mapping");

  if (input.kind === "callReview" && (await ctx.db.get(input.ref as Id<"callReviews">))?.status !== "ready") return no("not_finished");
  if (input.kind === "proposal") {
    const proposal = (await ctx.db.get(input.ref as Id<"proposals">))!;
    if (proposal.status !== "ready") return no("not_finished");
    // The call it was written from comes first, so a proposal never arrives without where it came from.
    if (!links.some((row) => row.kind === "callReview" && row.ref === proposal.reviewId)) return no("review_not_linked");
  }
  if (input.kind === "assetVersion") {
    const asset = (await ctx.db.get(input.ref as Id<"assets">))!;
    if (asset.status !== "approved" || asset.currentVersion !== input.version) return no("not_approved");
  }
  if (input.kind === "brief") {
    const plan = (await ctx.db.get(input.ref as Id<"engineeringOsPlans">))!;
    if (plan.engagementId && plan.engagementId !== engagement._id) return no("made_for_another");
  }
  if (input.kind === "attachment" && (await ctx.db.get(input.ref as Id<"engagementFiles">))?.engagementId !== engagement._id) return no("not_found");
  if (input.kind === "source") {
    // The same report twice is one report, whatever it was called when it came again.
    const row = (await sourceRows(ctx, engagement, input.ref)).find((item) => item.revision === input.version)!;
    if (row.kind === "report") {
      for (const link of links.filter((item) => item.kind === "source")) {
        const other = (await sourceRows(ctx, engagement, link.ref)).find((item) => item.revision === link.version);
        if (other?.kind === "report" && other.key !== row.key && reportPrint(other) === reportPrint(row)) return { stop: null, found, existing: link };
      }
    }
  }
  return { stop: null, found, existing: null };
}
