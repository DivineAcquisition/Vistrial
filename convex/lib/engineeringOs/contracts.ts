/**
 * What a skill takes, hands back, may touch and needs approved, at one version (docs/engineering-os/registry.md).
 *
 * A contract for a skill that exists is read from its own module (convex/lib/skills.ts) and changes nothing about
 * it. A contract for a skill that does not exist yet says so: its handler is `none`, and nothing can run it.
 * Handlers and checks are code in this repository. Nothing stored or sent by a caller can name one.
 */
import { v, type GenericValidator } from "convex/values";

import { CATALOG } from "../../catalog";
import { INTERNAL_WORK } from "../briefing";
import type { ToolSlug } from "../registry";
import { skillFor } from "../skills";
import type { SkillModule } from "../../skills/types";
import { problemWith } from "./validate";

/**
 * What a skill may cause. There is no "send", "publish", "charge" or "change permission", so no contract can ask
 * for one. Delivering something a person approved is a separate permission, reserved for Phase 14.
 */
export const EFFECTS = ["draft", "record", "proposal", "approvalRequest"] as const;
export type Effect = (typeof EFFECTS)[number];
export const RESERVED_PERMISSIONS = ["approved-delivery"] as const;

/** none: reads or computes only. beforeUse: what it made waits for a person. beforeRun: this exact input at this exact version is approved first. */
export type ApprovalPolicy = "none" | "beforeUse" | "beforeRun";

export type Handler =
  /** An existing skill, run by the existing run path. `startedBy` is the function a screen calls today. */
  | { kind: "run"; startedBy: string }
  /** A small function with no side effects. */
  | { kind: "code"; compute: (input: never) => unknown }
  /** Not built. */
  | { kind: "none"; phase: string };

export type Refusal = { why: string; input: unknown; problem: RegExp };

export type SkillContract = {
  slug: string;
  version: number;
  name: string;
  /** Who the skill belongs to. Owning it is not the same as being allowed to use it: see the bindings. */
  owner: { agentSlug: string } | { roleId: string };
  input: GenericValidator;
  output: GenericValidator;
  /** Rules a shape cannot say. They return the problem in words, or null. */
  inputRule?: (input: never) => string | null;
  outputRule?: (output: never) => string | null;
  tools: readonly ToolSlug[];
  effects: readonly Effect[];
  approval: ApprovalPolicy;
  handler: Handler;
  /** Synthetic examples, checked by a test. */
  examples: { input: unknown; output: unknown; refused: readonly Refusal[] };
  /** How another agent's work on this skill is judged against the owner's. Without it the skill cannot be shared or transferred. */
  comparison?: {
    fixture: { key: string; revision: number; input: (clientId: string) => unknown };
    /** Fields where different words are harmless. `*` stands for any place in a list. Any other difference matters. */
    wording: readonly string[];
    /** What is wrong with a result that has the right shape. */
    policy: (input: never, output: never) => string[];
  };
  /** A harmless contract that only shows the registry working. It never makes a role active. */
  exampleOnly?: boolean;
};

export function inputProblem(contract: SkillContract, input: unknown): string | null {
  return problemWith(contract.input, input) ?? contract.inputRule?.(input as never) ?? null;
}
export function outputProblem(contract: SkillContract, output: unknown): string | null {
  return problemWith(contract.output, output) ?? contract.outputRule?.(output as never) ?? null;
}

// ---------- Skills that exist ----------

/** What the run path takes for every skill (startRunFor, convex/runs.ts). Screens check their own fields before that. */
const runFields = {
  /** The record the run works on, when it is not a project. */
  inputRef: v.optional(v.string()),
  mode: v.optional(v.union(v.literal("thorough"), v.literal("fast"))),
  model: v.optional(v.string()),
};
const onProject = v.object({ projectId: v.id("researchProjects"), ...runFields });
const onAnything = v.object({ projectId: v.optional(v.id("researchProjects")), ...runFields });
const startedRun = v.object({ runId: v.id("agentRuns") });

/** The function that starts each skill today, and what the skill may cause beyond the asset it drafts. */
export const STARTERS: Readonly<Record<string, { startedBy: string; also?: readonly Effect[] }>> = {
  "market-intelligence": { startedBy: "runs:start" },
  "offer-intelligence": { startedBy: "offerRuns:analyse" },
  "growth-diagnostics": { startedBy: "skillIntake:start" },
  "creative-production": { startedBy: "creative:start" },
  "landing-page-teardown": { startedBy: "landingTeardown:start" },
  "landing-page-build": { startedBy: "firstPackage:advance" },
  "industry-trends": { startedBy: "planner:monthly", also: ["record"] },
  "task-proposer": { startedBy: "planner:weekly", also: ["proposal", "record"] },
  "pipeline-forensics": { startedBy: "dealmakerChat:startPipelineReview" },
  "conversation-intelligence": { startedBy: "callReviews:request", also: ["record", "proposal"] },
  "deal-briefing": { startedBy: "dealBriefings:request", also: ["record"] },
  "follow-up-engine": { startedBy: "dealFollowUps:draft", also: ["draft"] },
  "objection-playbook": { startedBy: "objectionPlaybook:request", also: ["record"] },
  "proposal-architect": { startedBy: "proposals:request", also: ["record"] },
  "playbook-study": { startedBy: "playbook:study", also: ["record"] },
};

function fromModule(built: SkillModule): SkillContract {
  const starter = STARTERS[built.slug];
  const listed = CATALOG.flatMap((agent) => agent.skills).find((row) => row.slug === built.slug);
  const example = built.needsProject ? { projectId: "synthetic-project" } : {};
  return {
    slug: built.slug,
    version: built.version,
    name: listed?.name ?? built.name,
    owner: { agentSlug: built.agentSlug },
    input: built.needsProject ? onProject : onAnything,
    output: startedRun,
    tools: built.tools,
    effects: [...new Set<Effect>([...(built.output ? (["draft"] as const) : []), ...(starter.also ?? [])])],
    approval: built.output && !INTERNAL_WORK.has(built.slug) ? "beforeUse" : "none",
    handler: { kind: "run", startedBy: starter.startedBy },
    examples: {
      input: example,
      output: { runId: "synthetic-run" },
      refused: [
        { why: "An extra tool asked for by the caller", input: { ...example, tools: ["web.search"] }, problem: /tools is not part/ },
        ...(built.needsProject ? [{ why: "No project", input: {}, problem: /projectId is missing/ }] : []),
      ],
    },
  };
}

/** Every product skill that exists, as a contract. Development skills are left out. */
export function existingContracts(): SkillContract[] {
  return Object.keys(STARTERS).flatMap((slug) => {
    const built = skillFor(slug, false);
    return built ? [fromModule(built)] : [];
  });
}

// ---------- The example two roles share ----------

const reportStatus = v.union(v.literal("received"), v.literal("duplicate"), v.literal("missingDeadline"), v.literal("approvalDenied"));
type ReportStatus = "received" | "duplicate" | "missingDeadline" | "approvalDenied";

function countReports(input: { statuses: ReportStatus[] }) {
  const of = (status: ReportStatus) => input.statuses.filter((row) => row === status).length;
  return { received: of("received"), duplicate: of("duplicate"), missingDeadline: of("missingDeadline"), approvalDenied: of("approvalDenied") };
}

export const EXAMPLE_SKILL = "example-report-count";

export const exampleContract: SkillContract = {
  slug: EXAMPLE_SKILL,
  version: 1,
  name: "Count example reports",
  owner: { roleId: "inspector" },
  input: v.object({ clientId: v.id("clients"), statuses: v.array(reportStatus) }),
  output: v.object({ received: v.number(), duplicate: v.number(), missingDeadline: v.number(), approvalDenied: v.number() }),
  tools: [],
  effects: [],
  approval: "none",
  handler: { kind: "code", compute: countReports },
  exampleOnly: true,
  examples: {
    input: { clientId: "synthetic-client", statuses: ["received", "duplicate", "missingDeadline", "approvalDenied"] },
    output: { received: 1, duplicate: 1, missingDeadline: 1, approvalDenied: 1 },
    refused: [{ why: "A status nobody defined", input: { clientId: "synthetic-client", statuses: ["sent"] }, problem: /statuses\[0\]/ }],
  },
};
