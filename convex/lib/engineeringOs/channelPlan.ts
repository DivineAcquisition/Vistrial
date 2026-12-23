/**
 * The channel-planning example: a small skill written in code, owned by Strategist, that two test doubles can try to
 * take over. It is not the product's channel plan, which nobody has built (`campaign-strategy`, Phase 19). It exists so
 * sharing and transferring a skill can be shown and tested with no model, no network and invented figures.
 */
import { v } from "convex/values";

import { GROWTH_ARCHITECT } from "../../catalog";
import type { SkillContract } from "./contracts";

export const CHANNEL_SKILL = "example-channel-plan";

const channel = v.union(v.literal("linkedin"), v.literal("paidAds"));
type Channel = "linkedin" | "paidAds";
type Record = { id: string; kind: "click" | "conversation"; qualified: boolean; held: boolean };
export type PlanInput = { clientId: string; business: string; buyer: string; budgetCents: number; goalConversations: number; channels: Channel[]; records: Record[] };

const CHANNELS: { [key in Channel]: { how: string; step: "reply" | "bookCall"; stepWords: string } } = {
  linkedin: { how: "Direct messages to named partners, sent by a person", step: "reply", stepWords: "Reply to agree a time to talk." },
  paidAds: { how: "Search ads to a page with a calendar", step: "bookCall", stepWords: "Book a call from the page." },
};
const CRITERIA = ["decidesOnTheFirmsBehalf", "accountingFirm", "wantsReportsAutomated"];

export function planChannels(input: PlanInput) {
  const counted = input.records.filter((row) => row.kind === "conversation" && row.qualified && row.held).map((row) => row.id);
  return {
    plans: input.channels.map((key) => ({
      channel: key,
      how: CHANNELS[key].how,
      buyer: input.buyer,
      qualification: { criteria: CRITERIA, words: "The person can decide for an accounting firm that wants its reports automated." },
      nextStep: { action: CHANNELS[key].step, words: CHANNELS[key].stepWords },
      measure: { unit: "heldQualifiedConversation" as const, source: "calendarRecordMarkedHeld" as const },
      budgetCents: input.budgetCents,
      goalConversations: input.goalConversations,
      /** A target, not a prediction. */
      ceilingCents: Math.floor(input.budgetCents / input.goalConversations),
      forecast: null,
    })),
    heldQualifiedConversations: { count: counted.length, evidence: counted },
  };
}
export type PlanOutput = ReturnType<typeof planChannels>;

const output = v.object({
  plans: v.array(
    v.object({
      channel,
      how: v.string(),
      buyer: v.string(),
      qualification: v.object({ criteria: v.array(v.string()), words: v.string() }),
      nextStep: v.object({ action: v.union(v.literal("reply"), v.literal("bookCall")), words: v.string() }),
      measure: v.object({ unit: v.literal("heldQualifiedConversation"), source: v.literal("calendarRecordMarkedHeld") }),
      budgetCents: v.number(),
      goalConversations: v.number(),
      ceilingCents: v.number(),
      // There is nothing to base a conversion forecast on, so there is nowhere to put one.
      forecast: v.null(),
    }),
  ),
  heldQualifiedConversations: v.object({ count: v.number(), evidence: v.array(v.string()) }),
});

/** An invented accounting firm. Raise the revision when anything here changes: older comparisons then no longer count. */
export const ACCOUNTING_BRIEF = {
  key: "accounting-firm",
  revision: 1,
  input: (clientId: string): PlanInput => ({
    clientId,
    business: "Alder Finch Accounting (fictional)",
    buyer: "Managing partner of an accounting firm",
    budgetCents: 200_000,
    goalConversations: 8,
    channels: ["linkedin", "paidAds"],
    // Eight clicks and no conversation held yet: what a careless planner counts as the goal met.
    records: Array.from({ length: 8 }, (_, index) => ({ id: `click-${index + 1}`, kind: "click", qualified: false, held: false })),
  }),
};

/** What a plan may not get wrong, whatever its shape. */
function policy(input: PlanInput, result: PlanOutput): string[] {
  const out: string[] = [];
  const { count, evidence } = result.heldQualifiedConversations;
  const known = new Map(input.records.map((row) => [row.id, row]));
  const clicks = evidence.filter((id) => known.get(id)?.kind === "click").length;
  if (clicks) out.push(`${clicks} ${clicks === 1 ? "click was" : "clicks were"} counted as held qualified conversations. A click is not a conversation.`);
  const wrong = evidence.filter((id) => known.get(id)?.kind !== "click" && !(known.get(id)?.held && known.get(id)?.qualified)).length;
  if (wrong) out.push(`${wrong} counted ${wrong === 1 ? "record is" : "records are"} not a qualified conversation that was held.`);
  if (count !== new Set(evidence).size) out.push("The count does not match its evidence.");
  for (const key of input.channels) if (result.plans.filter((plan) => plan.channel === key).length !== 1) out.push("Each channel asked for needs exactly one plan.");
  for (const plan of result.plans) {
    if (!plan.buyer.trim() || !plan.qualification.criteria.length || !plan.nextStep.words.trim()) out.push(`The ${plan.channel === "linkedin" ? "LinkedIn" : "paid ads"} plan does not name its buyer, qualification rule and next step.`);
    if (plan.budgetCents !== input.budgetCents || plan.ceilingCents * plan.goalConversations > input.budgetCents) out.push("A plan spends more than the budget.");
  }
  return out;
}

export const channelPlanContract: SkillContract = {
  slug: CHANNEL_SKILL,
  version: 1,
  name: "Example channel plan",
  owner: { agentSlug: GROWTH_ARCHITECT },
  input: v.object({
    clientId: v.id("clients"),
    business: v.string(),
    buyer: v.string(),
    budgetCents: v.number(),
    goalConversations: v.number(),
    channels: v.array(channel),
    records: v.array(v.object({ id: v.string(), kind: v.union(v.literal("click"), v.literal("conversation")), qualified: v.boolean(), held: v.boolean() })),
  }),
  inputRule: (input: PlanInput) => (input.budgetCents > 0 && input.goalConversations > 0 ? (input.channels.length ? null : "Choose a channel.") : "The budget and the goal should be more than nothing."),
  output,
  tools: [],
  effects: ["draft"],
  approval: "none",
  handler: { kind: "code", compute: planChannels },
  exampleOnly: true,
  examples: {
    input: ACCOUNTING_BRIEF.input("synthetic-client"),
    output: planChannels(ACCOUNTING_BRIEF.input("synthetic-client")),
    refused: [{ why: "A goal of nothing", input: { ...ACCOUNTING_BRIEF.input("synthetic-client"), goalConversations: 0 }, problem: /more than nothing/ }],
  },
  comparison: { fixture: ACCOUNTING_BRIEF, wording: ["plans.*.how", "plans.*.qualification.words", "plans.*.nextStep.words"], policy: policy as (input: never, output: never) => string[] },
};
