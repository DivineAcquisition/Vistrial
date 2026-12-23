/**
 * Stand-ins for an agent that has its own way of doing Strategist's example skill. They are not roles, are never
 * counted among the 14 and exist only in a synthetic workspace. The brief suggested trying the skill on Marketer
 * (its "Creator"), but Marketer has nothing built to run, so it stays planned and these are labelled for what they are.
 */
import type { PlanOutput } from "./channelPlan";
import type { PlanInput } from "./channelPlan";
import { CHANNEL_SKILL, planChannels } from "./channelPlan";
import type { RoleDefinition } from "./registry";

export type TestDouble = RoleDefinition & { run: (skillSlug: string, version: number, input: unknown) => unknown };

const base = { group: "growth" as const, needs: "The accounting brief.", handsBack: "A channel plan.", phase: "05" };

export const CAREFUL_PLANNER = "double-careful-planner";
export const CLICK_COUNTER = "double-click-counter";

export const TEST_DOUBLES: readonly TestDouble[] = [
  {
    ...base,
    id: CAREFUL_PLANNER,
    name: "Careful planner",
    sort: 100,
    job: "A test double. Plans the same way as Strategist, in its own words.",
    limits: "Not an agent. Runs only in this test workspace.",
    run: (skillSlug, version, input) => {
      if (skillSlug !== CHANNEL_SKILL || version !== 1) return undefined;
      const plan = planChannels(input as PlanInput);
      return { ...plan, plans: plan.plans.map((row) => ({ ...row, nextStep: { ...row.nextStep, words: row.channel === "linkedin" ? "Answer with a time that suits." : "Pick a time on the page's calendar." } })) };
    },
  },
  {
    ...base,
    id: CLICK_COUNTER,
    name: "Click counter",
    sort: 101,
    job: "A test double that is wrong on purpose: it counts clicks as conversations.",
    limits: "Not an agent. Its transfer should always be refused.",
    run: (skillSlug, version, input) => {
      if (skillSlug !== CHANNEL_SKILL || version !== 1) return undefined;
      const { records } = input as PlanInput;
      // The right shape, and wrong.
      const counted: PlanOutput = { ...planChannels(input as PlanInput), heldQualifiedConversations: { count: records.length, evidence: records.map((row) => row.id) } };
      return counted;
    },
  },
];
