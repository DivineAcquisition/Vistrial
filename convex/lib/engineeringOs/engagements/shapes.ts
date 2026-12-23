/** The records of a client engagement (docs/engineering-os/engagements.md). Shapes only, so the schema can read them alone. */
import { v, type Infer } from "convex/values";

/** discovery needs no proposal. delivery needs one the client accepted. completed needs every milestone accepted. */
export const engagementStage = v.union(v.literal("discovery"), v.literal("scoping"), v.literal("delivery"), v.literal("completed"), v.literal("archived"));
export type Stage = Infer<typeof engagementStage>;

/**
 * What an engagement may point to. `ref` is the record's own id, or for a synthetic source its key. A brief is a finished
 * plan of Director's, by the plan revision's id.
 */
export const linkKind = v.union(v.literal("lead"), v.literal("callReview"), v.literal("proposal"), v.literal("brief"), v.literal("assetVersion"), v.literal("source"), v.literal("attachment"));
export type LinkKind = Infer<typeof linkKind>;

export const linkFields = {
  kind: linkKind,
  ref: v.string(),
  /** The version it was linked at, for a record that has versions. */
  version: v.optional(v.number()),
  state: v.union(v.literal("linked"), v.literal("unlinked")),
  /** For a record that does not say which client it is about: why a person decided it is this one. */
  mapping: v.optional(v.string()),
  addedBy: v.string(),
  addedAt: v.number(),
  removedBy: v.optional(v.string()),
  removedAt: v.optional(v.number()),
};

export const review = v.object({
  result: v.union(v.literal("met"), v.literal("rejected")),
  by: v.string(),
  at: v.number(),
  note: v.string(),
  /** The condition and evidence that were judged. Change either and this decides nothing. */
  digest: v.string(),
});
export const criterion = v.object({
  key: v.string(),
  /** Something a person can check, in one sentence. */
  condition: v.string(),
  required: v.boolean(),
  evidence: v.array(v.id("engagementLinks")),
  review: v.optional(review),
});
export type Criterion = Infer<typeof criterion>;

export const blocker = v.object({ reason: v.string(), ownerMemberId: v.id("members"), since: v.number() });

/** One time the milestone was accepted, with what was judged. Kept when it is opened again. */
export const acceptance = v.object({
  by: v.string(),
  at: v.number(),
  revision: v.number(),
  criteria: v.array(v.object({ condition: v.string(), by: v.string(), at: v.number(), note: v.string() })),
  reopened: v.optional(v.object({ by: v.string(), at: v.number(), reason: v.string() })),
});

export const pricing = v.object({ priceCents: v.number(), /** Never leaves the team. */ directCostCents: v.number(), by: v.string(), at: v.number() });

/** What a client may ever be shown. Reviews, calls, leads, briefs, notes, files and costs are not on it and cannot be asked for. */
export const disclosureSubject = v.union(
  v.object({ kind: v.literal("outcome") }),
  v.object({ kind: v.literal("price") }),
  v.object({ kind: v.literal("milestone"), id: v.id("engagementMilestones") }),
  v.object({ kind: v.literal("document"), id: v.id("engagementLinks") }),
);
export type DisclosureSubject = Infer<typeof disclosureSubject>;
export const disclosureState = v.union(v.literal("waiting"), v.literal("approved"), v.literal("declined"), v.literal("withdrawn"));

export const eventTopic = v.union(v.literal("engagement"), v.literal("evidence"), v.literal("delivery"), v.literal("client"));
/** What an event of an engagement carries beside the usual. Older events have none of it. */
export const engagementEventFields = {
  engagementId: v.optional(v.id("engagements")),
  topic: v.optional(eventTopic),
  ref: v.optional(v.object({ kind: v.string(), id: v.string(), version: v.optional(v.number()) })),
  /** The engagement's or milestone's revision after it. */
  revision: v.optional(v.number()),
  /** client: it changed what the client may see. It is still an internal event, and is never itself shown to one. */
  audience: v.optional(v.union(v.literal("internal"), v.literal("client"))),
};

export const LIMITS = { title: 80, text: 500, criteria: 12, evidence: 20, fileBytes: 1_000_000, fileName: 120 } as const;
/** By what they are, not what they are named. Nothing a browser would run. */
export const FILE_TYPES: Readonly<Record<string, string>> = { "application/pdf": "PDF", "image/png": "PNG image", "image/jpeg": "JPEG image", "text/plain": "Text", "text/csv": "Spreadsheet (CSV)" };
