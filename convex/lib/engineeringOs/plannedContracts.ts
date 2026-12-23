/**
 * One contract for each role that is not built yet, so the phase that builds it starts from an agreed shape. The
 * examples are illustrations. None of these has a handler, and none can run.
 */
import { v } from "convex/values";

import { GROWTH_ARCHITECT } from "../../catalog";
import type { Effect, SkillContract } from "./contracts";

const clientId = v.id("clients");
const CLIENT = "synthetic-meridian";
const versionRef = v.object({ id: v.string(), version: v.number() });
const evidence = v.array(v.object({ sourceId: v.string(), statement: v.string() }));
const REF = { id: "record-1", version: 1 };

type Plan = Pick<SkillContract, "slug" | "name" | "input" | "output" | "inputRule" | "examples"> & { phase: string; owner: SkillContract["owner"]; effects?: readonly Effect[] };
const planned = ({ phase, effects = ["draft"], ...rest }: Plan): SkillContract => ({ ...rest, version: 1, tools: [], effects, approval: "beforeUse", handler: { kind: "none", phase } });
const missing = (field: string, input: Record<string, unknown>) => {
  const rest = { ...input };
  delete rest[field];
  return { why: `No ${field}`, input: rest, problem: new RegExp(`${field} is missing`) };
};

const delegation = { clientId: CLIENT, goal: "Reports drafted for review", steps: [{ roleId: "analyst", skillSlug: "confirm-discovery", version: 1, reason: "The source platform is unknown." }] };
const channelPlan = { clientId: CLIENT, offer: REF, idealCustomer: "Advisory firms with weekly client reports", economics: { dealValueCents: null, capacityPerMonth: 2 } };
const research = { clientId: CLIENT, question: "Which firms report weekly?", publicSources: ["https://example.com"] };
const outreach = { clientId: CLIENT, prospectId: "prospect-1", fitEvidence: [{ sourceId: "s1", statement: "Publishes weekly reports" }], suppression: "clear" };
const content = { clientId: CLIENT, strategy: REF, strategyApproved: true, brandKit: REF, format: "email" };
const discovery = { clientId: CLIENT, transcriptIds: ["transcript-1"], questions: ["Where do the reports come from?"] };
const design = { clientId: CLIENT, assessment: REF, constraints: ["A manager approves every report"] };
const estimate = { clientId: CLIENT, design: REF, hours: [{ task: "Draft reports", hours: 40 }], directCostCents: 250_000 };
const build = { clientId: CLIENT, design: REF, designApproved: true, estimate: REF };
const inspection = { clientId: CLIENT, buildPackage: REF, criteria: [{ id: "c1", statement: "A duplicate is flagged" }] };
const delivery = { clientId: CLIENT, engagementId: "engagement-1", acceptedProposal: REF, milestones: [{ title: "First drafted Friday", dueOn: null, ownerId: null }] };
const monitoring = { clientId: CLIENT, baseline: REF, baselineApproved: true, window: { from: "2027-01-01", to: "2027-01-31" }, measurements: [{ key: "hoursPerLead", value: null, sourceId: null }] };

const needsApproved = (field: string, words: string) => (input: Record<string, unknown>) => (input[field] === true ? null : words);

export const PLANNED_CONTRACTS: readonly SkillContract[] = [
  planned({
    slug: "plan-delegation",
    name: "Plan and delegate",
    owner: { roleId: "director" },
    phase: "07",
    // Each step names a role, a skill and a version. It cannot name a tool, so Director can pass on nothing a role does not have.
    input: v.object({ clientId, goal: v.string(), steps: v.array(v.object({ roleId: v.string(), skillSlug: v.string(), version: v.number(), reason: v.string() })) }),
    output: v.object({ accepted: v.array(v.number()), refused: v.array(v.object({ step: v.number(), reason: v.string() })), summary: v.string(), evidence }),
    effects: ["proposal"],
    examples: {
      input: delegation,
      output: { accepted: [], refused: [{ step: 0, reason: "planned" }], summary: "Nothing can start yet.", evidence: [] },
      refused: [{ why: "Widening a role's tools", input: { ...delegation, steps: [{ ...delegation.steps[0], tools: ["web.search"] }] }, problem: /tools is not part/ }],
    },
  }),
  planned({
    // The catalog has held this slug as "coming soon" since the start. It keeps its owner.
    slug: "campaign-strategy",
    name: "Channel plan",
    owner: { agentSlug: GROWTH_ARCHITECT },
    phase: "19",
    input: v.object({ clientId: v.optional(clientId), offer: versionRef, idealCustomer: v.string(), economics: v.object({ dealValueCents: v.union(v.number(), v.null()), capacityPerMonth: v.union(v.number(), v.null()) }) }),
    output: v.object({ primaryChannel: v.string(), why: v.string(), messages: v.array(v.string()), firstTest: v.object({ days: v.number(), stopWhen: v.string() }), evidence, missing: v.array(v.string()) }),
    examples: { input: channelPlan, output: { primaryChannel: "warm introductions", why: "No ad results are on record.", messages: ["Get Friday back"], firstTest: { days: 7, stopWhen: "No reply from 20 people" }, evidence: [], missing: ["dealValueCents"] }, refused: [missing("offer", channelPlan)] },
  }),
  planned({
    slug: "account-research",
    name: "Account research",
    owner: { roleId: "researcher" },
    phase: "20",
    input: v.object({ clientId, question: v.string(), publicSources: v.array(v.string()) }),
    output: v.object({ findings: v.array(v.object({ statement: v.string(), sourceId: v.string(), basis: v.union(v.literal("observed"), v.literal("inferred")) })), unanswered: v.array(v.string()) }),
    examples: { input: research, output: { findings: [{ statement: "Reports go out on Fridays", sourceId: "s1", basis: "observed" }], unanswered: ["The platform"] }, refused: [missing("question", research)] },
  }),
  planned({
    slug: "outreach-draft",
    name: "Draft outreach",
    owner: { roleId: "prospector" },
    phase: "20",
    input: v.object({ clientId, prospectId: v.string(), fitEvidence: evidence, suppression: v.union(v.literal("clear"), v.literal("suppressed"), v.literal("unknown")) }),
    inputRule: (input: { suppression: string }) => (input.suppression === "clear" ? null : "This person may not be contacted, or nobody has checked."),
    output: v.object({ fits: v.boolean(), subject: v.string(), body: v.string(), evidence }),
    examples: { input: outreach, output: { fits: true, subject: "Your Friday reports", body: "A draft for a person to read.", evidence: [] }, refused: [{ why: "Suppression not checked", input: { ...outreach, suppression: "unknown" }, problem: /may not be contacted/ }] },
  }),
  planned({
    slug: "content-draft",
    name: "Draft content",
    owner: { agentSlug: "campaign-execution" },
    phase: "21",
    input: v.object({ clientId, strategy: versionRef, strategyApproved: v.boolean(), brandKit: versionRef, format: v.union(v.literal("email"), v.literal("post"), v.literal("page")) }),
    inputRule: needsApproved("strategyApproved", "The strategy is not approved."),
    output: v.object({ draft: versionRef, claims: evidence }),
    examples: { input: content, output: { draft: REF, claims: [] }, refused: [{ why: "A strategy nobody approved", input: { ...content, strategyApproved: false }, problem: /not approved/ }] },
  }),
  planned({
    slug: "confirm-discovery",
    name: "Confirm discovery",
    owner: { roleId: "analyst" },
    phase: "09",
    input: v.object({ clientId, transcriptIds: v.array(v.string()), questions: v.array(v.string()) }),
    output: v.object({ snapshotId: v.string(), facts: v.array(v.object({ key: v.string(), value: v.union(v.string(), v.number(), v.null()), sourceId: v.string(), state: v.union(v.literal("proposed"), v.literal("missing"), v.literal("conflict")) })), constraints: v.array(v.string()) }),
    examples: { input: discovery, output: { snapshotId: "snapshot-1", facts: [{ key: "sourcePlatform", value: null, sourceId: "transcript-1", state: "missing" }], constraints: ["A manager approves every report"] }, refused: [missing("transcriptIds", discovery)] },
  }),
  planned({
    slug: "workflow-design",
    name: "Design a workflow",
    owner: { roleId: "architect" },
    phase: "11",
    input: v.object({ clientId, assessment: versionRef, constraints: v.array(v.string()) }),
    output: v.object({ design: versionRef, steps: v.array(v.object({ id: v.string(), title: v.string(), approval: v.boolean() })), mustSimulate: v.array(v.string()) }),
    examples: { input: design, output: { design: REF, steps: [{ id: "release", title: "Release to the client", approval: true }], mustSimulate: ["duplicate", "missing deadline", "denied approval"] }, refused: [missing("assessment", design)] },
  }),
  planned({
    slug: "scope-estimate",
    name: "Estimate scope and margin",
    owner: { roleId: "estimator" },
    phase: "13",
    input: v.object({ clientId, design: versionRef, hours: v.array(v.object({ task: v.string(), hours: v.number() })), directCostCents: v.union(v.number(), v.null()) }),
    // It has no price field: a person sets the price.
    output: v.object({ hoursTotal: v.number(), directCostCents: v.union(v.number(), v.null()), marginAtPrice: v.array(v.object({ priceCents: v.number(), margin: v.number() })), missing: v.array(v.string()) }),
    examples: { input: estimate, output: { hoursTotal: 40, directCostCents: 250_000, marginAtPrice: [{ priceCents: 1_000_000, margin: 0.75 }], missing: [] }, refused: [missing("design", estimate)] },
  }),
  planned({
    slug: "implementation-package",
    name: "Prepare an implementation package",
    owner: { roleId: "engineer" },
    phase: "16",
    input: v.object({ clientId, design: versionRef, designApproved: v.boolean(), estimate: versionRef }),
    inputRule: needsApproved("designApproved", "The design is not approved."),
    output: v.object({ buildPackage: versionRef, tasks: v.array(v.string()), criteria: v.array(v.string()) }),
    examples: { input: build, output: { buildPackage: REF, tasks: ["Import reports"], criteria: ["A duplicate is flagged"] }, refused: [{ why: "A design nobody approved", input: { ...build, designApproved: false }, problem: /not approved/ }] },
  }),
  planned({
    slug: "acceptance-review",
    name: "Review acceptance",
    owner: { roleId: "inspector" },
    phase: "17",
    input: v.object({ clientId, buildPackage: versionRef, criteria: v.array(v.object({ id: v.string(), statement: v.string() })) }),
    output: v.object({ results: v.array(v.object({ criterionId: v.string(), result: v.union(v.literal("met"), v.literal("notMet"), v.literal("noEvidence")), evidence })) }),
    examples: { input: inspection, output: { results: [{ criterionId: "c1", result: "noEvidence", evidence: [] }] }, refused: [missing("criteria", inspection)] },
  }),
  planned({
    slug: "delivery-plan",
    name: "Track delivery",
    owner: { roleId: "coordinator" },
    phase: "15",
    input: v.object({ clientId, engagementId: v.string(), acceptedProposal: versionRef, milestones: v.array(v.object({ title: v.string(), dueOn: v.union(v.string(), v.null()), ownerId: v.union(v.string(), v.null()) })) }),
    output: v.object({ plan: versionRef, blocked: v.array(v.string()), scopeChanges: v.array(v.string()) }),
    examples: { input: delivery, output: { plan: REF, blocked: ["First drafted Friday has no owner or date"], scopeChanges: [] }, refused: [missing("acceptedProposal", delivery)] },
  }),
  planned({
    slug: "performance-review",
    name: "Review performance",
    owner: { roleId: "monitor" },
    phase: "18",
    input: v.object({ clientId, baseline: versionRef, baselineApproved: v.boolean(), window: v.object({ from: v.string(), to: v.string() }), measurements: v.array(v.object({ key: v.string(), value: v.union(v.number(), v.null()), sourceId: v.union(v.string(), v.null()) })) }),
    inputRule: needsApproved("baselineApproved", "The baseline is not approved."),
    output: v.object({ rows: v.array(v.object({ key: v.string(), state: v.union(v.literal("measured"), v.literal("unverified")), value: v.union(v.number(), v.null()) })) }),
    examples: { input: monitoring, output: { rows: [{ key: "hoursPerLead", state: "unverified", value: null }] }, refused: [{ why: "A baseline nobody approved", input: { ...monitoring, baselineApproved: false }, problem: /not approved/ }] },
  }),
];
