/**
 * Advisor's six skills, reserved. None can run: Phase 10 builds the arithmetic, in code and not in a model, and
 * Phase 14 the approved delivery. What is fixed here is what each may be given and may hand back, so a missing
 * figure stays missing, an estimate is never called a result, and nothing private reaches a client's document.
 */
import { v } from "convex/values";

import type { SkillContract } from "./contracts";

const PHASE = "10";
const advisor = { owner: { roleId: "advisor" }, version: 1, tools: [], handler: { kind: "none", phase: PHASE } } as const;

const clientId = v.id("clients");
/** One immutable version of a record. */
const versionRef = v.object({ id: v.string(), version: v.number() });
const horizon = v.object({ startsOn: v.string(), months: v.number() });
const unit = v.union(v.literal("cents"), v.literal("hours"), v.literal("count"), v.literal("rate"));
/** estimated: worked out from inputs. confirmed: a person stated it. realized: measured afterwards, never worked out here. */
const basis = v.union(v.literal("estimated"), v.literal("confirmed"), v.literal("realized"));

const DAY = /^\d{4}-\d{2}-\d{2}$/;
type Horizon = { startsOn: string; months: number };
const horizonProblem = (row: Horizon) => (!DAY.test(row.startsOn) ? "The horizon's start should be a date." : row.months > 0 ? null : "The horizon should be longer than nothing.");
const MERIDIAN = "synthetic-meridian";
const YEAR = { startsOn: "2027-01-01", months: 12 };

const fact = v.object({
  key: v.string(),
  value: v.union(v.number(), v.string(), v.null()),
  unit: v.union(unit, v.null()),
  period: v.union(v.string(), v.null()),
  sourceId: v.string(),
  state: v.union(v.literal("proposed"), v.literal("confirmed"), v.literal("missing")),
  conflictsWith: v.array(v.string()),
});
type Fact = { key: string; value: number | string | null; state: "proposed" | "confirmed" | "missing" };

export const extractAssumptions: SkillContract = {
  ...advisor,
  slug: "extract-assumptions",
  name: "Extract assumptions",
  input: v.object({ clientId, snapshotId: v.string(), confirmed: v.array(fact), evidence: v.array(v.object({ id: v.string(), text: v.string() })) }),
  output: v.object({ snapshotId: v.string(), facts: v.array(fact) }),
  inputRule: (input: { evidence: unknown[]; confirmed: Fact[] }) =>
    !input.evidence.length ? "There is no evidence to read." : input.confirmed.some((row) => row.state !== "confirmed") ? "Only values a person confirmed belong in confirmed." : null,
  outputRule: (output: { facts: Fact[] }) => {
    for (const row of output.facts) {
      if (row.state === "confirmed") return "Only a person confirms a value.";
      if ((row.state === "missing") !== (row.value === null)) return "A missing value is empty, and an empty value is missing.";
    }
    return null;
  },
  effects: ["draft"],
  approval: "beforeUse",
  examples: {
    input: { clientId: MERIDIAN, snapshotId: "snapshot-1", confirmed: [], evidence: [{ id: "e1", text: "5 leads each spend 5 hours every Friday." }] },
    output: {
      snapshotId: "snapshot-1",
      facts: [
        { key: "hoursPerLead", value: 5, unit: "hours", period: "week", sourceId: "e1", state: "proposed", conflictsWith: [] },
        { key: "contributionMargin", value: null, unit: "rate", period: null, sourceId: "e1", state: "missing", conflictsWith: [] },
      ],
    },
    refused: [{ why: "No evidence", input: { clientId: MERIDIAN, snapshotId: "snapshot-1", confirmed: [], evidence: [] }, problem: /no evidence/ }],
  },
};

const change = v.object({ key: v.string(), from: v.union(v.number(), v.null()), to: v.number(), unit });
const money = v.object({ cents: v.union(v.number(), v.null()), basis });
type Money = { cents: number | null; basis: "estimated" | "confirmed" | "realized" };
const claimsResult = (rows: Money[]) => (rows.some((row) => row.basis === "realized") ? "A comparison is an estimate. Only a measurement is realized." : null);

export const compareScenarios: SkillContract = {
  ...advisor,
  slug: "compare-scenarios",
  name: "Compare scenarios",
  input: v.object({
    clientId,
    baseline: v.object({ ref: versionRef, approved: v.boolean(), horizon }),
    scenarios: v.array(v.object({ key: v.string(), horizon, changes: v.array(change), costsCents: v.union(v.number(), v.null()), rampMonths: v.number(), capacityHours: v.union(v.number(), v.null()) })),
  }),
  output: v.object({
    horizon,
    rows: v.array(v.object({ key: v.string(), revenue: money, contribution: money, cash: money, recoveredHours: v.object({ hours: v.union(v.number(), v.null()), basis }) })),
    /** Gains counted in more than one figure, such as recovered time that is also cash. */
    overlaps: v.array(v.string()),
    missing: v.array(v.string()),
  }),
  inputRule: (input: { baseline: { approved: boolean; horizon: Horizon }; scenarios: { horizon: Horizon; rampMonths: number }[] }) => {
    if (!input.baseline.approved) return "The baseline is not approved.";
    if (!input.scenarios.length) return "There is nothing to compare.";
    const bad = horizonProblem(input.baseline.horizon);
    if (bad) return bad;
    for (const row of input.scenarios) {
      if (row.horizon.startsOn !== input.baseline.horizon.startsOn || row.horizon.months !== input.baseline.horizon.months) return "Every scenario needs the baseline's own horizon.";
      if (row.rampMonths < 0 || row.rampMonths > row.horizon.months) return "The ramp does not fit the horizon.";
    }
    return null;
  },
  outputRule: (output: { rows: { revenue: Money; contribution: Money; cash: Money; recoveredHours: { hours: number | null; basis: Money["basis"] } }[]; missing: string[] }) =>
    claimsResult(output.rows.flatMap((row) => [row.revenue, row.contribution, row.cash, { cents: null, basis: row.recoveredHours.basis }])) ??
    (output.rows.some((row) => row.contribution.cents === null) && !output.missing.length ? "Say what is missing when a figure is." : null),
  effects: ["draft"],
  approval: "beforeUse",
  examples: {
    input: {
      clientId: MERIDIAN,
      baseline: { ref: { id: "case-1", version: 1 }, approved: true, horizon: YEAR },
      scenarios: [{ key: "drafted-reports", horizon: YEAR, changes: [{ key: "hoursPerLead", from: 5, to: 1, unit: "hours" }], costsCents: null, rampMonths: 0, capacityHours: 1040 }],
    },
    // Recovered time is known; the margin is not, so neither contribution nor cash is.
    output: {
      horizon: YEAR,
      rows: [{ key: "drafted-reports", revenue: { cents: 0, basis: "estimated" }, contribution: { cents: null, basis: "estimated" }, cash: { cents: null, basis: "estimated" }, recoveredHours: { hours: 1040, basis: "estimated" } }],
      overlaps: ["Recovered time is not cash until hours are cut or resold."],
      missing: ["contributionMargin"],
    },
    refused: [
      {
        why: "Conflicting periods",
        input: { clientId: MERIDIAN, baseline: { ref: { id: "case-1", version: 1 }, approved: true, horizon: YEAR }, scenarios: [{ key: "a", horizon: { ...YEAR, months: 6 }, changes: [], costsCents: 0, rampMonths: 0, capacityHours: 0 }] },
        problem: /own horizon/,
      },
      { why: "A baseline nobody approved", input: { clientId: MERIDIAN, baseline: { ref: { id: "case-1", version: 1 }, approved: false, horizon: YEAR }, scenarios: [] }, problem: /not approved/ },
    ],
  },
};

export const solveBreakEven: SkillContract = {
  ...advisor,
  slug: "solve-break-even",
  name: "Solve break-even",
  /** A missing or zero contribution is a fair question. The honest answer to it is "insufficient data". */
  input: v.object({ clientId, caseRef: versionRef, unitContributionCents: v.union(v.number(), v.null()), investmentCents: v.union(v.number(), v.null()), horizon, currentWins: v.union(v.number(), v.null()), currentOpportunities: v.union(v.number(), v.null()) }),
  output: v.union(
    v.object({ result: v.literal("solved"), additionalWins: v.number(), conversionChange: v.union(v.number(), v.null()), basis: v.literal("estimated"), formula: v.string() }),
    v.object({ result: v.literal("insufficientData"), missing: v.array(v.string()) }),
  ),
  inputRule: (input: { horizon: Horizon; investmentCents: number | null; currentWins: number | null; currentOpportunities: number | null }) =>
    horizonProblem(input.horizon) ??
    ([input.investmentCents, input.currentWins, input.currentOpportunities].some((row) => row !== null && row < 0) ? "An investment or a count cannot be below zero." : null),
  outputRule: (output: { result: string; missing?: string[] }) => (output.result === "insufficientData" && !output.missing?.length ? "Say what is missing." : null),
  effects: ["draft"],
  approval: "beforeUse",
  examples: {
    input: { clientId: MERIDIAN, caseRef: { id: "case-1", version: 1 }, unitContributionCents: 0, investmentCents: 1_000_000, horizon: YEAR, currentWins: null, currentOpportunities: null },
    output: { result: "insufficientData", missing: ["unitContributionCents"] },
    refused: [{ why: "A horizon of nothing", input: { clientId: MERIDIAN, caseRef: { id: "case-1", version: 1 }, unitContributionCents: null, investmentCents: null, horizon: { ...YEAR, months: 0 }, currentWins: null, currentOpportunities: null }, problem: /longer than nothing/ }],
  },
};

type Ref = { id: string; version: number };

export const explainChanges: SkillContract = {
  ...advisor,
  slug: "explain-changes",
  name: "Explain changes",
  input: v.object({ clientId, before: versionRef, after: versionRef }),
  output: v.object({
    deltas: v.array(v.object({ key: v.string(), before: v.union(v.number(), v.null()), after: v.union(v.number(), v.null()), unit, formula: v.string(), basis: v.union(v.literal("estimated"), v.literal("confirmed")) })),
    assumptions: v.array(v.string()),
    nextQuestion: v.string(),
  }),
  inputRule: (input: { before: Ref; after: Ref }) =>
    input.before.id !== input.after.id ? "Both versions should be of the same case." : input.after.version > input.before.version ? null : "The second version should be the later one.",
  effects: ["draft"],
  approval: "beforeUse",
  examples: {
    input: { clientId: MERIDIAN, before: { id: "case-1", version: 1 }, after: { id: "case-1", version: 2 } },
    output: { deltas: [{ key: "hoursPerLead", before: 5, after: 1, unit: "hours", formula: "after - before", basis: "estimated" }], assumptions: ["52 working Fridays a year"], nextQuestion: "Which hours would be cut, and which resold?" },
    refused: [{ why: "Two different cases", input: { clientId: MERIDIAN, before: { id: "case-1", version: 1 }, after: { id: "case-2", version: 2 } }, problem: /same case/ }],
  },
};

export const prepareAssessment: SkillContract = {
  ...advisor,
  slug: "prepare-assessment",
  name: "Prepare assessment",
  /** `projection` is everything a client's document may hold. There is no field for a margin, a note or a transcript, and an extra one is refused. */
  input: v.object({
    clientId,
    caseRef: versionRef,
    caseApproved: v.boolean(),
    brandKit: versionRef,
    projection: v.object({ headline: v.string(), figures: v.array(v.object({ label: v.string(), value: v.string(), basis })), assumptions: v.array(v.string()) }),
  }),
  output: v.object({ presentation: versionRef, executivePdf: versionRef, emailDraft: versionRef }),
  inputRule: (input: { caseApproved: boolean }) => (input.caseApproved ? null : "The case is not approved."),
  effects: ["draft"],
  approval: "beforeUse",
  examples: {
    input: {
      clientId: MERIDIAN,
      caseRef: { id: "case-1", version: 2 },
      caseApproved: true,
      brandKit: { id: "da-brand", version: 1 },
      projection: { headline: "Friday reports, drafted for review", figures: [{ label: "Capacity target", value: "$36,400 a year", basis: "estimated" }], assumptions: ["Realized savings are unverified"] },
    },
    output: { presentation: { id: "deck-1", version: 1 }, executivePdf: { id: "pdf-1", version: 1 }, emailDraft: { id: "email-1", version: 1 } },
    refused: [
      {
        why: "A private margin in the client's copy",
        input: { clientId: MERIDIAN, caseRef: { id: "case-1", version: 2 }, caseApproved: true, brandKit: { id: "da-brand", version: 1 }, projection: { headline: "x", figures: [], assumptions: [], privateMargin: 0.75 } },
        problem: /privateMargin is not part/,
      },
    ],
  },
};

const DIGEST = /^[0-9a-f]{64}$/;

export const requestDeliveryApproval: SkillContract = {
  ...advisor,
  slug: "request-delivery-approval",
  name: "Request delivery approval",
  handler: { kind: "none", phase: "14" },
  input: v.object({
    clientId,
    /** A call a person attended, never one that was only scheduled. */
    attendedCallId: v.string(),
    engagementId: v.string(),
    recipient: v.object({ contactId: v.string(), verifiedAt: v.union(v.number(), v.null()) }),
    asset: versionRef,
    /** Of the exact content. An edit makes a new one, so an old approval no longer fits. */
    contentDigest: v.string(),
    /** The same request twice is one request. */
    requestKey: v.string(),
  }),
  output: v.object({ approvalId: v.id("approvals"), asset: versionRef, contentDigest: v.string() }),
  inputRule: (input: { recipient: { verifiedAt: number | null }; contentDigest: string; requestKey: string }) =>
    input.recipient.verifiedAt === null ? "The recipient is not verified." : !DIGEST.test(input.contentDigest) ? "The content digest is not one." : input.requestKey ? null : "The request needs a key.",
  // It asks a person. It has no way to send, and no tool: sending is the separate "approved-delivery" permission.
  effects: ["approvalRequest"],
  approval: "beforeUse",
  examples: {
    input: { clientId: MERIDIAN, attendedCallId: "call-1", engagementId: "engagement-1", recipient: { contactId: "contact-1", verifiedAt: 1 }, asset: { id: "deck-1", version: 1 }, contentDigest: "a".repeat(64), requestKey: "deck-1:1" },
    output: { approvalId: "synthetic-approval", asset: { id: "deck-1", version: 1 }, contentDigest: "a".repeat(64) },
    refused: [
      {
        why: "A recipient nobody verified",
        input: { clientId: MERIDIAN, attendedCallId: "call-1", engagementId: "engagement-1", recipient: { contactId: "contact-1", verifiedAt: null }, asset: { id: "deck-1", version: 1 }, contentDigest: "a".repeat(64), requestKey: "k" },
        problem: /not verified/,
      },
    ],
  },
};

export const ADVISOR_CONTRACTS: readonly SkillContract[] = [extractAssumptions, compareScenarios, solveBreakEven, explainChanges, prepareAssessment, requestDeliveryApproval];
