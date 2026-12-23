/**
 * Client engagements: what was agreed with a client, what is holding it up, and the records behind it
 * (docs/engineering-os/engagements.md). Synthetic workspaces in development only, like the rest of Engineering OS.
 *
 * It points to the sales records that exist and never copies, converts or changes one. Accepting a milestone, moving a stage
 * or approving a line for the client writes here and nowhere else: nothing is sent, started or shared by any of it.
 */
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { hasSecondFactor } from "./lib/access";
import { workspaceMutation, workspaceQuery, type MemberAccess } from "./lib/builders";
import { engineeringOsDecision, type EngineeringOsAction } from "./lib/engineeringOs/access";
import { latestSources } from "./lib/engineeringOs/director/guard";
import { activeLinks, linkStop, resolve, type Engagement } from "./lib/engineeringOs/engagements/links";
import { acceptStops, closedStop, criterionStop, digestOfCriterion, disclosed, knownLinks, mayOwn, milestonesOf, nextStages, owners, reviewState, stageStop, type Known, type Milestone } from "./lib/engineeringOs/engagements/rules";
import { LIMITS, disclosureSubject, engagementStage, eventTopic, linkKind, type Criterion, type LinkKind } from "./lib/engineeringOs/engagements/shapes";
import { cleanReason, once, type EventInput } from "./lib/engineeringOs/operations";
import { notFound, userError } from "./lib/errors";

export type Ctx = (QueryCtx | MutationCtx) & MemberAccess;

// ---------- Who may ask ----------

/** A client, once the caller may see it and may do this. Every refusal reads the same and names nothing. */
export async function enterClient(ctx: Ctx, action: EngineeringOsAction, clientId: string) {
  if (!hasSecondFactor(ctx.identity)) notFound();
  const decision = await engineeringOsDecision(ctx, { workspaceId: ctx.workspaceId, userId: ctx.identity.subject, action });
  if (!decision.ok) notFound();
  const id = ctx.db.normalizeId("clients", clientId);
  // The client guard leaves out a client the member is not assigned to.
  const client = id ? await ctx.db.get(id) : null;
  if (!client || client.workspaceId !== ctx.workspaceId) notFound();
  return { client, operator: decision.operator && ctx.role !== "viewer" };
}

/** An engagement by the id in its address, through its client. */
export async function open(ctx: Ctx, action: EngineeringOsAction, engagementId: string) {
  const id = ctx.db.normalizeId("engagements", engagementId);
  const engagement = id ? await ctx.db.get(id) : null;
  if (!engagement || engagement.workspaceId !== ctx.workspaceId) notFound();
  return { engagement, ...(await enterClient(ctx, action, engagement.clientId)) };
}

// ---------- What is shown ----------

/** Tells two clients of one name apart: their website, or the end of their record's id. */
const secondName = (client: Doc<"clients">) => client.business?.website.replace(/^https?:\/\//, "").replace(/\/.*$/, "") || `Record ${client._id.slice(-6)}`;

async function names(ctx: Ctx) {
  const members = await ctx.db.query("members").withIndex("by_workspace", (q) => q.eq("workspaceId", ctx.workspaceId)).collect();
  return {
    member: (id: Id<"members">) => members.find((row) => row._id === id)?.displayName ?? "A former member",
    user: (userId: string) => (userId === "engineeringOs" ? "Vistrial" : (members.find((row) => row.userId === userId)?.displayName ?? "A former member")),
  };
}

const engagementsOf = (ctx: Ctx, clientId: Id<"clients">) => ctx.db.query("engagements").withIndex("by_client", (q) => q.eq("workspaceId", ctx.workspaceId).eq("clientId", clientId)).order("desc").collect();

/** What holds up the next milestone, and who can do something about it. */
function holdUp(milestones: readonly Milestone[], who: Awaited<ReturnType<typeof names>>) {
  const next = milestones.find((row) => row.status === "open");
  return next ? { id: next._id, title: next.title, due: next.due ?? null, blocker: next.blocker ? { reason: next.blocker.reason, owner: who.member(next.blocker.ownerMemberId), since: next.blocker.since } : null, owner: who.member(next.ownerMemberId) } : null;
}

export const clients = workspaceQuery({
  args: {},
  handler: async (ctx) => {
    if (!hasSecondFactor(ctx.identity)) notFound();
    const decision = await engineeringOsDecision(ctx, { workspaceId: ctx.workspaceId, userId: ctx.identity.subject, action: "read" });
    if (!decision.ok) notFound();
    const out = [];
    for (const status of ["active", "archived"] as const) {
      for (const row of await ctx.db.query("clients").withIndex("by_workspace", (q) => q.eq("workspaceId", ctx.workspaceId).eq("status", status)).collect()) {
        const all = await engagementsOf(ctx, row._id);
        out.push({ id: row._id, name: row.name, second: secondName(row), archived: status === "archived", engagements: all.filter((item) => item.stage !== "archived").length });
      }
    }
    return { operator: decision.operator && ctx.role !== "viewer", clients: out };
  },
});

export const list = workspaceQuery({
  args: { clientId: v.string() },
  handler: async (ctx, args) => {
    const { client, operator } = await enterClient(ctx, "read", args.clientId);
    const who = await names(ctx);
    const rows = [];
    for (const row of await engagementsOf(ctx, client._id)) rows.push({ id: row._id, title: row.title, stage: row.stage, owner: who.member(row.ownerMemberId), nextDecision: row.nextDecision, targetDate: row.targetDate ?? null, next: holdUp(await milestonesOf(ctx, row), who) });
    const mayCreate = operator && client.status === "active";
    return { client: { id: client._id, name: client.name, second: secondName(client), archived: client.status === "archived" }, operator, mayCreate, owners: mayCreate ? await owners(ctx, { workspaceId: ctx.workspaceId, clientId: client._id }) : [], engagements: rows };
  },
});

function linkView({ link, found }: Known, who: Awaited<ReturnType<typeof names>>) {
  return {
    id: link._id,
    kind: link.kind,
    // One that can no longer be read says so and nothing else, not even what it was called.
    title: found?.title ?? "No longer available",
    detail: found?.detail ?? "The record is gone, or you may not see it.",
    version: link.version ?? null,
    newer: found?.newest && link.version && found.newest > link.version ? found.newest : null,
    flag: found?.flag ?? null,
    readable: found !== null,
    /** What opens it: a plan of Director's. Every other kind opens in the side panel. */
    plan: found && link.kind === "brief" ? link.ref : null,
    mapping: link.mapping ?? null,
    by: who.user(link.addedBy),
    at: link.addedAt,
  };
}

async function milestoneView(row: Milestone, all: Milestone[], links: Known[], who: Awaited<ReturnType<typeof names>>) {
  return {
    id: row._id,
    title: row.title,
    deliverable: row.deliverable,
    owner: { id: row.ownerMemberId, name: who.member(row.ownerMemberId) },
    due: row.due ?? null,
    status: row.status,
    blocker: row.blocker ? { reason: row.blocker.reason, owner: { id: row.blocker.ownerMemberId, name: who.member(row.blocker.ownerMemberId) }, since: row.blocker.since } : null,
    dependsOn: row.dependsOn.map((id) => ({ id, title: all.find((item) => item._id === id)?.title ?? "A milestone that is gone" })),
    criteria: await Promise.all(row.criteria.map(async (item) => ({ key: item.key, condition: item.condition, required: item.required, evidence: item.evidence, state: await reviewState(item, links), stop: criterionStop(item, links), digest: await digestOfCriterion(item, links), review: item.review ? { by: who.user(item.review.by), at: item.review.at, note: item.review.note, result: item.review.result } : null }))),
    /** What stands between it and being accepted. */
    stops: await acceptStops(row, all, links),
    acceptances: row.acceptances.map((item) => ({ by: who.user(item.by), at: item.at, criteria: item.criteria.map((one) => ({ ...one, by: who.user(one.by) })), reopened: item.reopened ? { ...item.reopened, by: who.user(item.reopened.by) } : null })),
    revision: row.revision,
  };
}

const disclosuresOf = (ctx: Ctx, engagement: Engagement) => ctx.db.query("engagementDisclosures").withIndex("by_engagement", (q) => q.eq("workspaceId", ctx.workspaceId).eq("engagementId", engagement._id)).collect();

/** Approved lines whose subject is still what was approved, oldest first. This is all a client could ever be sent. */
async function clientLines(ctx: Ctx, engagement: Engagement, milestones: Milestone[], links: Known[]) {
  const out: { title: string; words: string; at: number }[] = [];
  for (const row of await disclosuresOf(ctx, engagement)) {
    if (row.state !== "approved") continue;
    const now = await disclosed(engagement, row.subject, milestones, links);
    if (now && now.digest === row.digest) out.push({ title: now.name, words: now.fixed ?? row.words, at: row.decidedAt! });
  }
  return out.sort((a, b) => a.at - b.at);
}

export const get = workspaceQuery({
  args: { engagementId: v.string() },
  handler: async (ctx, args) => {
    const { engagement, client, operator } = await open(ctx, "read", args.engagementId);
    const who = await names(ctx);
    const links = await knownLinks(ctx, engagement, ctx.member);
    const milestones = await milestonesOf(ctx, engagement);
    const stages = [];
    for (const to of nextStages(engagement)) stages.push({ to, stop: await stageStop(ctx, engagement, to, links) });
    const disclosures = [];
    for (const row of await disclosuresOf(ctx, engagement)) {
      const now = await disclosed(engagement, row.subject, milestones, links);
      disclosures.push({ id: row._id, subject: row.subject, name: now?.name ?? "No longer available", words: now?.fixed ?? row.words, state: row.state === "approved" && now?.digest !== row.digest ? ("outOfDate" as const) : row.state, digest: row.digest, by: who.user(row.decidedBy ?? row.askedBy), at: row.decidedAt ?? row.askedAt });
    }
    const plans: { id: Id<"engineeringOsPlans">; planId: string; revision: number; at: number }[] = [];
    for (const plan of await ctx.db.query("engineeringOsPlans").withIndex("by_engagement", (q) => q.eq("workspaceId", ctx.workspaceId).eq("engagementId", engagement._id)).order("desc").take(20)) plans.push({ id: plan._id, planId: plan.planId, revision: plan.revision, at: plan.createdAt });
    return {
      id: engagement._id,
      client: { id: client._id, name: client.name, second: secondName(client), archived: client.status === "archived" },
      title: engagement.title,
      objective: engagement.objective,
      owner: { id: engagement.ownerMemberId, name: who.member(engagement.ownerMemberId) },
      stage: engagement.stage,
      stages: operator ? stages : [],
      nextDecision: engagement.nextDecision,
      targetDate: engagement.targetDate ?? null,
      revision: engagement.revision,
      createdBy: who.user(engagement.createdBy),
      createdAt: engagement.createdAt,
      operator,
      /** Nothing in it may be changed now, and why. */
      closed: await closedStop(ctx, engagement),
      next: holdUp(milestones, who),
      links: links.map((row) => linkView(row, who)),
      milestones: await Promise.all(milestones.map((row) => milestoneView(row, milestones, links, who))),
      /** Never sent to someone who may only look, and never part of what a client could see. */
      pricing: operator && engagement.pricing ? { priceCents: engagement.pricing.priceCents, directCostCents: engagement.pricing.directCostCents, by: who.user(engagement.pricing.by), at: engagement.pricing.at } : null,
      disclosures,
      plans: plans.filter((row, index) => plans.findIndex((other) => other.planId === row.planId) === index),
      owners: operator ? await owners(ctx, engagement) : [],
    };
  },
});

/** What is behind one link, read again from the record. */
export const linked = workspaceQuery({
  args: { engagementId: v.string(), linkId: v.string() },
  handler: async (ctx, args) => {
    const { engagement } = await open(ctx, "read", args.engagementId);
    const id = ctx.db.normalizeId("engagementLinks", args.linkId);
    const link = id ? await ctx.db.get(id) : null;
    // Unlinked is as good as never linked, except in the timeline.
    if (!link || link.engagementId !== engagement._id || link.state !== "linked") notFound();
    const found = await resolve(ctx, engagement, ctx.member, link.kind, link.ref, link.version);
    if (!found) notFound();
    const source = link.kind === "source" ? (await ctx.db.query("engineeringOsSources").withIndex("by_key", (q) => q.eq("workspaceId", ctx.workspaceId).eq("clientId", engagement.clientId).eq("key", link.ref)).collect()).find((row) => row.revision === link.version) : null;
    const lead = link.kind === "lead" ? await ctx.db.query("leadTimeline").withIndex("by_workspace_lead_at", (q) => q.eq("workspaceId", ctx.workspaceId).eq("leadId", link.ref as Id<"leads">)).order("desc").take(20) : [];
    return { ...linkView({ link, found }, await names(ctx)), recordedAt: found.at, parts: source?.parts ?? [], history: lead.map((row) => ({ at: row.at, kind: row.kind })) };
  },
});

/** Records that could be linked, each with what is in the way. A list to choose from: nothing is chosen for anyone. Phase 09 reads its sources here. */
export const candidates = workspaceQuery({
  args: { engagementId: v.string(), kind: linkKind },
  handler: async (ctx, args) => {
    const { engagement } = await open(ctx, "request", args.engagementId);
    const found: { ref: string; version?: number }[] = [];
    const { workspaceId } = ctx;
    const forClient = <T extends { clientId?: Id<"clients"> }>(rows: T[]) => rows.filter((row) => row.clientId === engagement.clientId);
    if (args.kind === "lead") for (const row of await ctx.db.query("leads").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(100)) found.push({ ref: row._id });
    if (args.kind === "callReview") for (const row of await ctx.db.query("callReviews").withIndex("by_workspace_client", (q) => q.eq("workspaceId", workspaceId).eq("clientId", engagement.clientId)).order("desc").take(50)) found.push({ ref: row._id });
    if (args.kind === "proposal") for (const row of await ctx.db.query("proposals").withIndex("by_workspace_client", (q) => q.eq("workspaceId", workspaceId).eq("clientId", engagement.clientId)).order("desc").take(50)) found.push({ ref: row._id });
    if (args.kind === "assetVersion") for (const row of forClient(await ctx.db.query("assets").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).order("desc").take(200))) found.push({ ref: row._id, version: row.currentVersion });
    if (args.kind === "brief") for (const row of forClient(await ctx.db.query("engineeringOsPlans").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).order("desc").take(60))) found.push({ ref: row._id, version: row.revision });
    if (args.kind === "source") for (const row of await latestSources(ctx, engagement)) found.push({ ref: row.key, version: row.revision });
    const out = [];
    for (const item of found) {
      const { stop, found: record, existing } = await linkStop(ctx, engagement, ctx.member, { kind: args.kind, ...item });
      // One the caller may not see, or that holds no brief, is left out rather than refused by name.
      if (!record || stop === "not_found") continue;
      out.push({ ref: item.ref, version: item.version ?? null, title: record.title, detail: record.detail, at: record.at, flag: record.flag, linked: existing !== null, stop });
    }
    return out;
  },
});

const TOPICS = v.optional(eventTopic);

/** What happened, newest first. Filtered before it is cut into pages, so a page is never short or a count wrong. */
export const timeline = workspaceQuery({
  args: { engagementId: v.string(), topic: TOPICS, clientOnly: v.optional(v.boolean()), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const { engagement } = await open(ctx, "read", args.engagementId);
    const who = await names(ctx);
    const page = await ctx.db
      .query("engineeringOsEvents")
      .withIndex("by_engagement", (q) => q.eq("workspaceId", ctx.workspaceId).eq("engagementId", engagement._id))
      .order("desc")
      .filter((q) => q.and(args.topic ? q.eq(q.field("topic"), args.topic) : true, args.clientOnly ? q.eq(q.field("audience"), "client") : true))
      .paginate(args.paginationOpts);
    return { ...page, page: page.page.map((row) => ({ id: row._id, at: row.at, by: who.user(row.actor), summary: row.summary, reason: row.reason, topic: row.topic ?? "engagement", audience: row.audience ?? "internal", revision: row.revision ?? null, ref: row.ref ? { kind: row.ref.kind, version: row.ref.version ?? null } : null })) };
  },
});

/** Exactly what a client could be shown, and nothing beside it: no ids, names of people, costs or titles nobody approved. */
export const clientPreview = workspaceQuery({
  args: { engagementId: v.string() },
  handler: async (ctx, args) => {
    const { engagement, client } = await open(ctx, "read", args.engagementId);
    return { client: client.name, lines: await clientLines(ctx, engagement, await milestonesOf(ctx, engagement), await knownLinks(ctx, engagement, ctx.member)) };
  },
});

const day = (at: number) => new Date(at).toISOString().slice(0, 10);

/** The same, as a file. The client's is written from the client's lines alone. */
export const exportOf = workspaceQuery({
  args: { engagementId: v.string(), audience: v.union(v.literal("internal"), v.literal("client")) },
  handler: async (ctx, args) => {
    const { engagement, client } = await open(ctx, "read", args.engagementId);
    const milestones = await milestonesOf(ctx, engagement);
    const links = await knownLinks(ctx, engagement, ctx.member);
    if (args.audience === "client") {
      const lines = await clientLines(ctx, engagement, milestones, links);
      return { name: "client-preview.md", text: [`# ${client.name}`, "", ...lines.map((row) => `- ${row.title}: ${row.words} (${day(row.at)})`), ...(lines.length ? [] : ["Nothing is approved for the client."])].join("\n") };
    }
    const who = await names(ctx);
    return {
      name: "engagement-internal.md",
      text: [
        `# ${engagement.title}`, "", "Internal. Not for the client.", "",
        `Client: ${client.name}`, `Owner: ${who.member(engagement.ownerMemberId)}`, `Stage: ${engagement.stage}`, `Objective: ${engagement.objective}`, `Next decision: ${engagement.nextDecision}`, `Target date: ${engagement.targetDate ?? "not set"}`, "",
        "## Milestones", "",
        ...milestones.flatMap((row) => [`- ${row.title}: ${row.status}, due ${row.due ?? "not set"}, owner ${who.member(row.ownerMemberId)}${row.blocker ? `. Held up: ${row.blocker.reason}` : ""}`, ...row.criteria.map((item) => `  - ${item.condition}`)]), "",
        "## Evidence", "",
        ...links.map((row) => `- ${row.found?.title ?? "No longer available"}${row.link.version ? `, version ${row.link.version}` : ""}`),
      ].join("\n"),
    };
  },
});

// ---------- What a person decides. Each names its permission, happens once and leaves an event with it. ----------

type Receipt = { outcome: "done"; id: string | null } | { outcome: "stale" } | { outcome: "refused"; reason: string };
const refused = (reason: string) => ({ receipt: { outcome: "refused" as const, reason } });
const operationId = v.string();

export function text(value: string, most: number, ask: string): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (!clean) throw userError(ask);
  if (clean.length > most) throw userError(`Keep it under ${most} characters.`);
  return clean;
}
function date(value: string | null): string | undefined {
  if (value === null) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || day(Date.parse(value)) !== value) throw userError("That is not a date.");
  return value;
}

/** One decision about one engagement. `work` runs in the transaction that stores its receipt and event. */
export function decide(ctx: MutationCtx & MemberAccess, id: string, engagement: Engagement, request: unknown, work: () => Promise<{ receipt: Receipt; event?: Omit<EventInput, "engagementId"> }>, whileClosed = false) {
  return once<Receipt>(ctx, { workspaceId: ctx.workspaceId, actor: ctx.identity.subject, operationId: id }, { engagement: engagement._id, request }, async () => {
    const closed = whileClosed ? null : await closedStop(ctx, engagement);
    if (closed) return refused(closed);
    const made = await work();
    return made.event ? { receipt: made.receipt, event: { ...made.event, engagementId: engagement._id, audience: made.event.audience ?? "internal" } } : { receipt: made.receipt };
  });
}

export const create = workspaceMutation({
  args: { operationId, clientId: v.string(), title: v.string(), objective: v.string(), ownerMemberId: v.string(), nextDecision: v.string(), targetDate: v.union(v.string(), v.null()) },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { client } = await enterClient(ctx, "request", args.clientId);
    const fields = { title: text(args.title, LIMITS.title, "Give it a title."), objective: text(args.objective, LIMITS.text, "Say what you agreed to pursue."), nextDecision: text(args.nextDecision, LIMITS.text, "Say what has to be decided next.") };
    const targetDate = date(args.targetDate);
    return once<Receipt>(ctx, { workspaceId: ctx.workspaceId, actor: ctx.identity.subject, operationId: id }, { create: args }, async () => {
      if (client.status !== "active") return refused("client_archived");
      const owner = await mayOwn(ctx, { workspaceId: ctx.workspaceId, clientId: client._id }, args.ownerMemberId);
      if (!owner) return refused("owner_not_allowed");
      // Two by one name could only be a second press from another tab, or two people meaning the same thing.
      if ((await engagementsOf(ctx, client._id)).some((row) => row.stage !== "archived" && row.title.toLowerCase() === fields.title.toLowerCase())) return refused("title_taken");
      const now = Date.now();
      const engagementId = await ctx.db.insert("engagements", { workspaceId: ctx.workspaceId, clientId: client._id, ...fields, ownerMemberId: owner._id, stage: "discovery", ...(targetDate ? { targetDate } : {}), revision: 1, createdBy: ctx.identity.subject, createdAt: now, updatedAt: now });
      return { receipt: { outcome: "done", id: engagementId }, event: { action: "engagementCreated", engagementId, topic: "engagement", audience: "internal", revision: 1, summary: `${fields.title} was created. ${owner.displayName} owns it.`, reason: fields.objective } };
    });
  },
});

export const update = workspaceMutation({
  args: { operationId, engagementId: v.string(), expectedRevision: v.number(), title: v.string(), objective: v.string(), ownerMemberId: v.string(), nextDecision: v.string(), targetDate: v.union(v.string(), v.null()), reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "request", args.engagementId);
    const reason = cleanReason(args.reason);
    const next = { title: text(args.title, LIMITS.title, "Give it a title."), objective: text(args.objective, LIMITS.text, "Say what you agreed to pursue."), nextDecision: text(args.nextDecision, LIMITS.text, "Say what has to be decided next."), targetDate: date(args.targetDate) };
    return decide(ctx, id, engagement, { update: args }, async () => {
      if (engagement.revision !== args.expectedRevision) return { receipt: { outcome: "stale" } };
      const owner = await mayOwn(ctx, engagement, args.ownerMemberId);
      if (!owner) return refused("owner_not_allowed");
      const who = await names(ctx);
      const changed = [
        ...(next.title !== engagement.title ? [`Title: ${engagement.title} to ${next.title}`] : []),
        ...(next.objective !== engagement.objective ? ["What was agreed was reworded"] : []),
        ...(owner._id !== engagement.ownerMemberId ? [`Owner: ${who.member(engagement.ownerMemberId)} to ${owner.displayName}`] : []),
        ...(next.nextDecision !== engagement.nextDecision ? ["The next decision changed"] : []),
        ...(next.targetDate !== engagement.targetDate ? [`Target date: ${engagement.targetDate ?? "not set"} to ${next.targetDate ?? "not set"}`] : []),
      ];
      if (!changed.length) return refused("nothing_changed");
      const revision = engagement.revision + 1;
      await ctx.db.patch(engagement._id, { ...next, ownerMemberId: owner._id, revision, updatedAt: Date.now() });
      return { receipt: { outcome: "done", id: engagement._id }, event: { action: "engagementChanged", topic: "engagement", revision, summary: `${changed.join(". ")}.`, reason } };
    });
  },
});

const STAGE = { discovery: "discovery", scoping: "scoping", delivery: "delivery", completed: "completed", archived: "the archive" } as const;

/** Moves it one step. It starts no work, sends nothing and leaves the CRM alone. */
export const move = workspaceMutation({
  args: { operationId, engagementId: v.string(), expectedRevision: v.number(), to: engagementStage, reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "review", args.engagementId);
    const reason = cleanReason(args.reason);
    return decide(ctx, id, engagement, { move: args }, async () => {
      if (engagement.revision !== args.expectedRevision) return { receipt: { outcome: "stale" } };
      const stop = await stageStop(ctx, engagement, args.to, await knownLinks(ctx, engagement, ctx.member));
      if (stop) return refused(stop);
      const revision = engagement.revision + 1;
      await ctx.db.patch(engagement._id, { stage: args.to, archivedFrom: args.to === "archived" ? engagement.stage : undefined, revision, updatedAt: Date.now() });
      return { receipt: { outcome: "done", id: engagement._id }, event: { action: "stageChanged", topic: "engagement", revision, summary: `It moved from ${STAGE[engagement.stage]} to ${STAGE[args.to]}.`, reason } };
    }, true);
  },
});

export const setPricing = workspaceMutation({
  args: { operationId, engagementId: v.string(), expectedRevision: v.number(), priceCents: v.number(), directCostCents: v.number(), reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "review", args.engagementId);
    const reason = cleanReason(args.reason);
    if (![args.priceCents, args.directCostCents].every((value) => Number.isInteger(value) && value >= 0 && value <= 100_000_000_00)) throw userError("Give both amounts, in dollars and cents.");
    return decide(ctx, id, engagement, { pricing: args }, async () => {
      if (engagement.revision !== args.expectedRevision) return { receipt: { outcome: "stale" } };
      const revision = engagement.revision + 1;
      await ctx.db.patch(engagement._id, { pricing: { priceCents: args.priceCents, directCostCents: args.directCostCents, by: ctx.identity.subject, at: Date.now() }, revision, updatedAt: Date.now() });
      // No amount in the history: more people may read it than may read the price.
      return { receipt: { outcome: "done", id: engagement._id }, event: { action: "pricingApproved", topic: "engagement", revision, summary: "A price was approved inside the team. The client has not accepted it.", reason } };
    });
  },
});

export const link = workspaceMutation({
  args: { operationId, engagementId: v.string(), kind: linkKind, ref: v.string(), version: v.optional(v.number()), mapping: v.optional(v.string()) },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "request", args.engagementId);
    const mapping = args.mapping === undefined ? undefined : cleanReason(args.mapping);
    return decide(ctx, id, engagement, { link: args }, async () => {
      const { stop, found, existing } = await linkStop(ctx, engagement, ctx.member, { kind: args.kind, ref: args.ref, ...(args.version === undefined ? {} : { version: args.version }), ...(mapping ? { mapping } : {}) });
      if (stop || !found) return refused(stop ?? "not_found");
      if (existing) return { receipt: { outcome: "done", id: existing._id } };
      return addLink(ctx, engagement, { kind: args.kind, ref: args.ref, version: args.version, mapping }, found.title, ctx.identity.subject);
    });
  },
});

/** Stores a link that `linkStop` has let through, with its event. */
export async function addLink(ctx: MutationCtx, engagement: Engagement, input: { kind: LinkKind; ref: string; version?: number; mapping?: string }, title: string, by: string) {
  const version = input.version === undefined ? {} : { version: input.version };
  const linkId = await ctx.db.insert("engagementLinks", { workspaceId: engagement.workspaceId, clientId: engagement.clientId, engagementId: engagement._id, kind: input.kind, ref: input.ref, ...version, state: "linked", ...(input.mapping ? { mapping: input.mapping } : {}), addedBy: by, addedAt: Date.now() });
  return { receipt: { outcome: "done" as const, id: linkId as string }, event: { action: "evidenceLinked", topic: "evidence" as const, ref: { kind: input.kind, id: linkId, ...version }, summary: `${title}${input.version ? `, version ${input.version},` : ""} was linked.`, reason: input.mapping ?? "It is about this client." } };
}

/** Ends a link. The record is not touched, the row and the history stay, and what rested on it has to be looked at again. */
export const unlink = workspaceMutation({
  args: { operationId, engagementId: v.string(), linkId: v.string(), reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "request", args.engagementId);
    const reason = cleanReason(args.reason);
    return decide(ctx, id, engagement, { unlink: args }, async () => {
      const row = (await activeLinks(ctx, engagement)).find((item) => item._id === args.linkId);
      if (!row) return refused("not_found");
      if (row.kind === "callReview") {
        const proposals = (await activeLinks(ctx, engagement)).filter((item) => item.kind === "proposal");
        for (const item of proposals) if ((await ctx.db.get(item.ref as Id<"proposals">))?.reviewId === row.ref) return refused("proposal_rests_on_it");
      }
      await ctx.db.patch(row._id, { state: "unlinked", removedBy: ctx.identity.subject, removedAt: Date.now() });
      const found = await resolve(ctx, engagement, ctx.member, row.kind, row.ref, row.version);
      return { receipt: { outcome: "done", id: row._id }, event: { action: "evidenceUnlinked", topic: "evidence", ref: { kind: row.kind, id: row._id, ...(row.version === undefined ? {} : { version: row.version }) }, summary: `${found?.title ?? "A record"} was unlinked. The record itself was not changed.`, reason } };
    });
  },
});

const criterionInput = v.object({ key: v.optional(v.string()), condition: v.string(), required: v.boolean(), evidence: v.array(v.string()) });

/** Criteria as stored, or why they cannot be. A review stays with a criterion only as far as its digest still matches. */
async function criteriaFrom(ctx: Ctx, engagement: Engagement, input: { key?: string; condition: string; required: boolean; evidence: string[] }[], before: readonly Criterion[]): Promise<Criterion[] | string> {
  if (!input.length || input.length > LIMITS.criteria) return "criteria_count";
  const links = await activeLinks(ctx, engagement);
  const out: Criterion[] = [];
  for (const [index, row] of input.entries()) {
    if (row.evidence.length > LIMITS.evidence || new Set(row.evidence).size !== row.evidence.length) return "evidence_not_linked";
    const evidence = row.evidence.map((id) => links.find((item) => item._id === id)?._id);
    if (evidence.some((id) => !id)) return "evidence_not_linked";
    const old = before.find((item) => item.key === row.key);
    out.push({ key: old?.key ?? `c${Date.now().toString(36)}${index}`, condition: text(row.condition, LIMITS.text, "Say what a person can check."), required: row.required, evidence: evidence as Id<"engagementLinks">[], ...(old?.review ? { review: old.review } : {}) });
  }
  return out;
}

/** The milestone, if it is this engagement's. */
async function milestoneOf(ctx: Ctx, engagement: Engagement, milestoneId: string) {
  const id = ctx.db.normalizeId("engagementMilestones", milestoneId);
  const row = id ? await ctx.db.get(id) : null;
  return row && row.engagementId === engagement._id ? row : notFound();
}

const reaches = (all: readonly Milestone[], from: Id<"engagementMilestones">, to: Id<"engagementMilestones">, seen = new Set<string>()): boolean => {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return (all.find((row) => row._id === from)?.dependsOn ?? []).some((next) => reaches(all, next, to, seen));
};

export const saveMilestone = workspaceMutation({
  args: { operationId, engagementId: v.string(), milestoneId: v.optional(v.string()), expectedRevision: v.optional(v.number()), title: v.string(), deliverable: v.string(), ownerMemberId: v.string(), due: v.union(v.string(), v.null()), dependsOn: v.array(v.string()), criteria: v.array(criterionInput), reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "request", args.engagementId);
    const old = args.milestoneId ? await milestoneOf(ctx, engagement, args.milestoneId) : null;
    const reason = cleanReason(args.reason);
    const fields = { title: text(args.title, LIMITS.title, "Give the milestone a title."), deliverable: text(args.deliverable, LIMITS.text, "Say what is handed over.") };
    const due = date(args.due);
    return decide(ctx, id, engagement, { milestone: args }, async () => {
      if (old && old.revision !== args.expectedRevision) return { receipt: { outcome: "stale" } };
      if (old?.status === "accepted") return refused("already_accepted");
      const owner = await mayOwn(ctx, engagement, args.ownerMemberId);
      if (!owner) return refused("owner_not_allowed");
      const all = await milestonesOf(ctx, engagement);
      const dependsOn = args.dependsOn.map((other) => all.find((row) => row._id === other)?._id);
      if (dependsOn.some((other) => !other) || (old && dependsOn.some((other) => reaches(all, other!, old._id)))) return refused("bad_dependency");
      const criteria = await criteriaFrom(ctx, engagement, args.criteria, old?.criteria ?? []);
      if (typeof criteria === "string") return refused(criteria);
      const next = { ...fields, ownerMemberId: owner._id, due, dependsOn: dependsOn as Id<"engagementMilestones">[], criteria };
      const revision = (old?.revision ?? 0) + 1;
      if (old) await ctx.db.patch(old._id, { ...next, revision });
      const milestoneId = old?._id ?? (await ctx.db.insert("engagementMilestones", { workspaceId: ctx.workspaceId, clientId: engagement.clientId, engagementId: engagement._id, ...next, status: "open", acceptances: [], revision, createdBy: ctx.identity.subject, createdAt: Date.now() }));
      const who = await names(ctx);
      const changed = old ? [...(old.ownerMemberId !== owner._id ? [`Owner: ${who.member(old.ownerMemberId)} to ${owner.displayName}`] : []), ...(old.due !== due ? [`Due: ${old.due ?? "not set"} to ${due ?? "not set"}`] : [])] : [];
      return { receipt: { outcome: "done", id: milestoneId }, event: { action: old ? "milestoneChanged" : "milestoneAdded", topic: "delivery", ref: { kind: "milestone", id: milestoneId }, revision, summary: `${fields.title} was ${old ? "changed" : "added"}.${changed.length ? ` ${changed.join(". ")}.` : ""}`, reason } };
    });
  },
});

export const setBlocker = workspaceMutation({
  args: { operationId, engagementId: v.string(), milestoneId: v.string(), expectedRevision: v.number(), blocker: v.union(v.object({ reason: v.string(), ownerMemberId: v.string() }), v.null()), reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "request", args.engagementId);
    const row = await milestoneOf(ctx, engagement, args.milestoneId);
    const reason = cleanReason(args.reason);
    const words = args.blocker ? text(args.blocker.reason, LIMITS.text, "Say what is in the way.") : null;
    return decide(ctx, id, engagement, { blocker: args }, async () => {
      if (row.revision !== args.expectedRevision) return { receipt: { outcome: "stale" } };
      if (row.status === "accepted") return refused("already_accepted");
      const owner = args.blocker ? await mayOwn(ctx, engagement, args.blocker.ownerMemberId) : null;
      if (args.blocker && !owner) return refused("owner_not_allowed");
      const revision = row.revision + 1;
      await ctx.db.patch(row._id, { blocker: owner ? { reason: words!, ownerMemberId: owner._id, since: Date.now() } : undefined, revision });
      return { receipt: { outcome: "done", id: row._id }, event: { action: owner ? "milestoneBlocked" : "milestoneUnblocked", topic: "delivery", ref: { kind: "milestone", id: row._id }, revision, summary: owner ? `${row.title} is held up: ${words} ${owner.displayName} can clear it.` : `${row.title} is no longer held up.`, reason } };
    });
  },
});

/** A reviewer's decision on one criterion, on exactly the condition and evidence they read. */
export const reviewCriterion = workspaceMutation({
  args: { operationId, engagementId: v.string(), milestoneId: v.string(), key: v.string(), digest: v.string(), result: v.union(v.literal("met"), v.literal("rejected")), note: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "review", args.engagementId);
    const row = await milestoneOf(ctx, engagement, args.milestoneId);
    const note = cleanReason(args.note);
    return decide(ctx, id, engagement, { review: args }, async () => {
      if (row.status === "accepted") return refused("already_accepted");
      const item = row.criteria.find((one) => one.key === args.key);
      if (!item) return refused("not_found");
      const links = await knownLinks(ctx, engagement, ctx.member);
      if ((await digestOfCriterion(item, links)) !== args.digest) return { receipt: { outcome: "stale" } };
      const stop = args.result === "met" ? criterionStop(item, links) : null;
      if (stop) return refused(stop);
      const revision = row.revision + 1;
      await ctx.db.patch(row._id, { revision, criteria: row.criteria.map((one) => (one.key === item.key ? { ...one, review: { result: args.result, by: ctx.identity.subject, at: Date.now(), note, digest: args.digest } } : one)) });
      return { receipt: { outcome: "done", id: row._id }, event: { action: args.result === "met" ? "criterionMet" : "criterionRejected", topic: "delivery", ref: { kind: "milestone", id: row._id }, revision, summary: `${row.title}: “${item.condition}” ${args.result === "met" ? "is met" : "needs more work"}.`, reason: note } };
    });
  },
});

/** Accepts a milestone inside the team. The client has accepted nothing by it, and nothing goes to them. */
export const acceptMilestone = workspaceMutation({
  args: { operationId, engagementId: v.string(), milestoneId: v.string(), expectedRevision: v.number(), note: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "review", args.engagementId);
    const row = await milestoneOf(ctx, engagement, args.milestoneId);
    const note = cleanReason(args.note);
    return decide(ctx, id, engagement, { accept: args }, async () => {
      if (row.revision !== args.expectedRevision) return { receipt: { outcome: "stale" } };
      const [stop] = await acceptStops(row, await milestonesOf(ctx, engagement), await knownLinks(ctx, engagement, ctx.member));
      if (stop) return refused(stop);
      const revision = row.revision + 1;
      const criteria = row.criteria.filter((item) => item.review?.result === "met").map((item) => ({ condition: item.condition, by: item.review!.by, at: item.review!.at, note: item.review!.note }));
      await ctx.db.patch(row._id, { status: "accepted", revision, acceptances: [...row.acceptances, { by: ctx.identity.subject, at: Date.now(), revision, criteria }] });
      return { receipt: { outcome: "done", id: row._id }, event: { action: "milestoneAccepted", topic: "delivery", ref: { kind: "milestone", id: row._id }, revision, summary: `${row.title} was accepted inside the team. Nothing was sent.`, reason: note } };
    });
  },
});

/** Opens it again. Who accepted it, when and on what stays; every criterion is judged afresh. */
export const reopenMilestone = workspaceMutation({
  args: { operationId, engagementId: v.string(), milestoneId: v.string(), expectedRevision: v.number(), reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "review", args.engagementId);
    const row = await milestoneOf(ctx, engagement, args.milestoneId);
    const reason = cleanReason(args.reason);
    return decide(ctx, id, engagement, { reopen: args }, async () => {
      if (row.revision !== args.expectedRevision) return { receipt: { outcome: "stale" } };
      if (row.status !== "accepted") return refused("not_accepted");
      const revision = row.revision + 1;
      const last = row.acceptances.length - 1;
      await ctx.db.patch(row._id, { status: "open", revision, criteria: row.criteria.map((item) => ({ key: item.key, condition: item.condition, required: item.required, evidence: item.evidence })), acceptances: row.acceptances.map((item, index) => (index === last ? { ...item, reopened: { by: ctx.identity.subject, at: Date.now(), reason } } : item)) });
      return { receipt: { outcome: "done", id: row._id }, event: { action: "milestoneReopened", topic: "delivery", ref: { kind: "milestone", id: row._id }, revision, summary: `${row.title} was opened again. Its earlier acceptance is kept.`, reason } };
    });
  },
});

/** Asks for a line the client could see. It stays inside until someone approves exactly this. */
export const askDisclosure = workspaceMutation({
  args: { operationId, engagementId: v.string(), subject: disclosureSubject, words: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "request", args.engagementId);
    return decide(ctx, id, engagement, { ask: args }, async () => {
      const now = await disclosed(engagement, args.subject, await milestonesOf(ctx, engagement), await knownLinks(ctx, engagement, ctx.member));
      if (!now) return refused("not_for_clients");
      const words = now.fixed ?? text(args.words, LIMITS.text, "Write what the client would read.");
      const same = JSON.stringify(args.subject);
      // A new one takes the place of the last about the same thing. An approved one shows until the new one is approved.
      for (const row of await disclosuresOf(ctx, engagement)) if (row.state === "waiting" && JSON.stringify(row.subject) === same) await ctx.db.patch(row._id, { state: "withdrawn", decidedBy: ctx.identity.subject, decidedAt: Date.now() });
      const disclosureId = await ctx.db.insert("engagementDisclosures", { workspaceId: ctx.workspaceId, clientId: engagement.clientId, engagementId: engagement._id, subject: args.subject, words, digest: now.digest, state: "waiting", askedBy: ctx.identity.subject, askedAt: Date.now() });
      return { receipt: { outcome: "done", id: disclosureId }, event: { action: "disclosureAsked", topic: "client", ref: { kind: "disclosure", id: disclosureId }, summary: `A line about “${now.name}” waits for approval. The client cannot see it yet.`, reason: "Someone asked for it." } };
    });
  },
});

export const decideDisclosure = workspaceMutation({
  args: { operationId, engagementId: v.string(), disclosureId: v.string(), digest: v.string(), to: v.union(v.literal("approved"), v.literal("declined"), v.literal("withdrawn")), reason: v.string() },
  syntheticToo: true,
  handler: async (ctx, { operationId: id, ...args }) => {
    const { engagement } = await open(ctx, "review", args.engagementId);
    const reason = cleanReason(args.reason);
    return decide(ctx, id, engagement, { decide: args }, async () => {
      const all = await disclosuresOf(ctx, engagement);
      const row = all.find((item) => item._id === args.disclosureId);
      if (!row) return refused("not_found");
      if (row.state !== (args.to === "withdrawn" ? "approved" : "waiting")) return refused("already_decided");
      const now = await disclosed(engagement, row.subject, await milestonesOf(ctx, engagement), await knownLinks(ctx, engagement, ctx.member));
      if (args.to === "approved" && (!now || now.digest !== row.digest || args.digest !== row.digest)) return { receipt: { outcome: "stale" } };
      const done = { decidedBy: ctx.identity.subject, decidedAt: Date.now() };
      if (args.to === "approved") for (const other of all) if (other.state === "approved" && JSON.stringify(other.subject) === JSON.stringify(row.subject)) await ctx.db.patch(other._id, { state: "withdrawn", ...done });
      await ctx.db.patch(row._id, { state: args.to, ...done });
      const said = { approved: "may be shown to the client. It has not been sent", declined: "was not approved for the client", withdrawn: "is no longer for the client" }[args.to];
      return { receipt: { outcome: "done", id: row._id }, event: { action: `disclosure${args.to === "approved" ? "Approved" : args.to === "declined" ? "Declined" : "Withdrawn"}`, topic: "client", audience: args.to === "declined" ? "internal" : "client", ref: { kind: "disclosure", id: row._id }, summary: `The line about “${now?.name ?? "something that is gone"}” ${said}.`, reason } };
    }, args.to === "withdrawn");
  },
});
