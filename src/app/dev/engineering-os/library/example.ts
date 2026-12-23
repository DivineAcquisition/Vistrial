import type { AgentDetail, Library, Preview, TransferDetail } from "@/components/engineering-os/library/words";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { ACCOUNTING_BRIEF, CHANNEL_SKILL, channelPlanContract, planChannels, type PlanInput } from "../../../../../convex/lib/engineeringOs/channelPlan";
import { REGISTRY, legacyOnly, roleStatus } from "../../../../../convex/lib/engineeringOs/registry";
import { CAREFUL_PLANNER, CLICK_COUNTER } from "../../../../../convex/lib/engineeringOs/testDoubles";
import { compareOutputs } from "../../../../../convex/lib/engineeringOs/transfers";

const AT = Date.UTC(2026, 11, 23, 15);
const STRATEGIST = "growth-architect";

/** The library as an operator sees it. `archived`: with Strategist archived. */
export function storyLibrary(archived: boolean): Library {
  return {
    operator: true,
    accessEndsAt: 0,
    agents: [...REGISTRY.roles, ...REGISTRY.testDoubles].map((role) => {
      const example = REGISTRY.bindings.some((row) => row.roleId === role.id && row.skillSlug.startsWith("example-"));
      const mine = role.id === STRATEGIST;
      return {
        id: role.id,
        name: role.name,
        job: role.job,
        group: role.group,
        double: REGISTRY.testDoubles.some((row) => row.id === role.id),
        state: mine && archived ? ("archived" as const) : example ? ("experimental" as const) : ("available" as const),
        reviewPending: false,
        readiness: roleStatus(REGISTRY, role) === "active" ? ("product" as const) : example ? ("example" as const) : ("none" as const),
        runnable: example && !archived ? 1 : 0,
        owned: REGISTRY.bindings.filter((row) => row.roleId === role.id && row.basis === "owner").length,
        shared: role.id === "director" ? 1 : 0,
        lastRun: mine ? { at: AT, status: "done" as const } : null,
        triggers: mine && !archived ? 1 : 0,
      };
    }),
    skills: REGISTRY.contracts.map((row) => {
      const ownerId = "agentSlug" in row.owner ? row.owner.agentSlug : row.owner.roleId;
      return {
        key: `${row.slug}@${row.version}`,
        slug: row.slug,
        name: row.name,
        version: row.version,
        state: row.handler.kind === "none" ? ("available" as const) : row.exampleOnly ? ("experimental" as const) : ("active" as const),
        reviewPending: false,
        owner: { id: ownerId, name: REGISTRY.roles.find((role) => role.id === ownerId)!.name },
        consumers: [],
        tools: row.tools.length,
        approval: row.approval,
        tests: row.handler.kind === "none" ? ("notBuilt" as const) : ("passing" as const),
        example: row.exampleOnly === true,
        handler: row.handler.kind === "run" ? ("product" as const) : row.handler.kind === "code" ? ("example" as const) : ("none" as const),
        lastRun: null,
      };
    }),
    legacy: legacyOnly().map((row) => ({ id: row.slug, name: row.name })),
    transfers: [],
  };
}

/** A comparison that passed, or the one that counts clicks as conversations. */
export function storyTransfer(kind: "passed" | "failed" | "candidate"): TransferDetail {
  const double = REGISTRY.testDoubles.find((row) => row.id === (kind === "failed" ? CLICK_COUNTER : CAREFUL_PLANNER))!;
  const input = ACCOUNTING_BRIEF.input("synthetic") as PlanInput;
  const source = planChannels(input);
  const candidate = double.run(CHANNEL_SKILL, 1, input);
  const problems = kind === "failed" ? channelPlanContract.comparison!.policy(input as never, candidate as never).map((row) => `${double.name}: ${row}`) : [];
  return {
    id: "story" as Id<"engineeringOsTransfers">,
    operator: true,
    intent: "transfer",
    status: kind,
    skill: "Example channel plan, version 1",
    source: "Strategist",
    target: double.name,
    reason: "To see whether it can take this over",
    failure: problems[0] ?? null,
    evidence: kind === "candidate" ? null : { input, source, candidate, differences: compareOutputs(channelPlanContract, source, candidate), problems, digest: "story", by: "Dana Reyes", at: AT },
    decision: null,
    stale: [],
    ownerRevision: 0,
    reversal: null,
    neverMoved: ["Tools and permissions", "Credentials", "Schedules"] as unknown as TransferDetail["neverMoved"],
    events: [],
  };
}

export const storyPreview: Preview = {
  subject: { kind: "agent", key: STRATEGIST, name: "Strategist" },
  from: "experimental",
  to: "archived",
  revision: 0,
  work: { queued: 3, running: 1, more: false },
  jobs: [],
  triggers: [{ id: "t" as Id<"engineeringOsTriggers">, name: "Monday channel plan" }],
  consumers: [{ skill: "Example channel plan", roleId: CAREFUL_PLANNER, name: "Careful planner" }],
  blockers: [],
  digest: "story",
};

export function storyAgent(): AgentDetail {
  const row = storyLibrary(false).agents.find((item) => item.id === STRATEGIST)!;
  const work = { client: "Meridian Advisory (fictional)", agentId: STRATEGIST, skill: "Example channel plan", agent: "Strategist", origin: "seeded" as const, reason: null, keptAsHistory: false, filing: "none" as const, hasOutput: true, status: "done" as const, at: AT };
  return {
    ...row,
    operator: true,
    simulates: false,
    limits: "Never publishes or contacts anyone.",
    needs: "Approved research and an offer.",
    handsBack: "Reports and strategies with their sources.",
    plannedFor: null,
    home: STRATEGIST,
    revision: 0,
    guidance: null,
    skills: [{ key: `${CHANNEL_SKILL}@1`, slug: CHANNEL_SKILL, name: "Example channel plan", version: 1, owns: true, owner: "Strategist", use: "on", tools: 0, approval: "none", runnable: true }],
    work: [
      { ...work, id: "w1" as Id<"engineeringOsWork">, version: 1 },
      { ...work, id: "w2" as Id<"engineeringOsWork">, version: null },
      { ...work, id: "w3" as Id<"engineeringOsWork">, version: 1, status: "blocked", hasOutput: false, filing: "cancelled", reason: "agent_archived" },
    ],
    triggers: [{ id: "t" as Id<"engineeringOsTriggers">, name: "Monday channel plan", state: "active", reason: null, nextAt: AT }],
    dependents: [],
    moves: [
      { to: "available", blockers: [] },
      { to: "archived", blockers: ["A share or transfer of it is under way. Finish or cancel that first."] },
    ],
    events: [],
  };
}

/** Advisor: planned, with nothing it can run. `reader`: as someone who may only look. */
export function storyAdvisor(reader: boolean): AgentDetail {
  const row = storyLibrary(false).agents.find((item) => item.id === "advisor")!;
  const role = REGISTRY.roles.find((item) => item.id === "advisor")!;
  return {
    ...row,
    operator: !reader,
    simulates: false,
    limits: role.limits,
    needs: role.needs,
    handsBack: role.handsBack,
    plannedFor: role.phase,
    home: null,
    revision: 0,
    guidance: null,
    skills: REGISTRY.contracts.filter((item) => "roleId" in item.owner && item.owner.roleId === "advisor").map((item) => ({ key: `${item.slug}@1`, slug: item.slug, name: item.name, version: 1, owns: true, owner: "Advisor", use: "notBuilt" as const, tools: 0, approval: item.approval, runnable: false })),
    work: [],
    triggers: [],
    dependents: [],
    moves: reader ? [] : [{ to: "active", blockers: ["Advisor is planned. Nothing of its own is built to run."] }],
    events: [],
  };
}
