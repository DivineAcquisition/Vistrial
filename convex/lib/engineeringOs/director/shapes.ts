/**
 * The records Director keeps (docs/engineering-os/director.md). Shapes only, so the schema can read them without
 * loading the checks or the pretend workers that use them.
 */
import { v, type Infer } from "convex/values";

import { revisionsValidator } from "../../agentLifecycle";

/** Skills that exist only as a simulation. Never in the registry, so the ordinary dispatcher has never heard of them. */
export const SIMULATED = "simulated-";
export const isSimulated = (skillSlug: string) => skillSlug.startsWith(SIMULATED);

/** One exact place in one revision of a source. */
export const evidenceRef = v.object({ source: v.string(), revision: v.number(), part: v.string() });
export type EvidenceRef = Infer<typeof evidenceRef>;

export const sourceKind = v.union(v.literal("note"), v.literal("report"), v.literal("review"), v.literal("decision"));
/** A missing value is null. It is never filled in. */
export const sourcePart = v.object({ id: v.string(), label: v.string(), text: v.union(v.string(), v.null()) });
export type SourcePart = Infer<typeof sourcePart>;
export const sourceFields = { key: v.string(), revision: v.number(), kind: sourceKind, title: v.string(), parts: v.array(sourcePart) };
export const sourceValidator = v.object(sourceFields);
export type Source = Infer<typeof sourceValidator>;

/** What makes two reports the same one: who, when and what it says. Never its name. */
export const reportPrint = (source: Pick<Source, "parts">) => ["lead", "period", "body"].map((id) => (source.parts.find((part) => part.id === id)?.text ?? "").toLowerCase().replace(/\s+/g, " ").trim()).join("|");

export const planStep = v.object({
  key: v.string(),
  title: v.string(),
  task: v.string(),
  roleId: v.string(),
  skillSlug: v.string(),
  /** Pinned. Another version is another plan. */
  version: v.number(),
  dependsOn: v.array(v.string()),
  /** The sources it may read, by key. Their revisions are the plan's. */
  inputs: v.array(v.string()),
  produces: v.string(),
  /** The only thing a step may cause: a draft inside this run. */
  effect: v.literal("draft"),
  approval: v.union(v.literal("none"), v.literal("beforeRun")),
  /** Units one attempt may use. */
  cap: v.number(),
});
export type PlanStep = Infer<typeof planStep>;

export const planFields = {
  /** The engagement it was asked for in. Missing on one made for the client as a whole. */
  engagementId: v.optional(v.id("engagements")),
  /** The same for every revision of one plan. */
  planId: v.string(),
  revision: v.number(),
  requestedBy: v.string(),
  request: v.string(),
  goal: v.string(),
  planner: v.object({ id: v.string(), version: v.number() }),
  mode: v.literal("simulation"),
  sources: v.array(v.object({ key: v.string(), revision: v.number() })),
  steps: v.array(planStep),
  /** Units the whole run may use, every attempt included. */
  ceiling: v.number(),
  /** Whether the first read of the reports fails on purpose, to practise a retry. */
  rehearse: v.boolean(),
  /** Names all of the above. A decision to start is a decision on this. */
  digest: v.string(),
};

/**
 * waiting: not started, or to be tried again. running: one attempt holds it. done: its output is kept. failed: a person may
 * try it again. blocked: a rule stopped it, and only a revised plan goes on. cancelled: the run was.
 */
export const stepState = v.union(v.literal("waiting"), v.literal("running"), v.literal("done"), v.literal("failed"), v.literal("blocked"), v.literal("cancelled"));
export type StepState = Infer<typeof stepState>;
export const runStep = v.object({
  key: v.string(),
  state: stepState,
  attempts: v.number(),
  /** The attempt that holds it, or the last one that did. */
  attemptId: v.optional(v.id("engineeringOsAttempts")),
  reason: v.optional(v.string()),
  /** The agent's and skill's revisions when the run was started. */
  lifecycle: revisionsValidator,
});
export type RunStep = Infer<typeof runStep>;

/** What a person last decided. How the run is doing is worked out from its steps and never stored. */
export const runControl = v.union(v.literal("active"), v.literal("paused"), v.literal("cancelled"));

/** discarded: it finished after the run could no longer use it. Its output is not kept. */
export const attemptState = v.union(v.literal("running"), v.literal("succeeded"), v.literal("failed"), v.literal("expired"), v.literal("cancelled"), v.literal("discarded"));
