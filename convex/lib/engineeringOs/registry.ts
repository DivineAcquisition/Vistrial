/**
 * The 14 roles of Engineering OS and what each may use (docs/engineering-os/registry.md).
 *
 * This is a view over the catalog and the skill modules, not a second list of agents. Strategist, Dealmaker
 * and Marketer are the existing agents under their existing slugs. The other eleven exist only here: nothing is written to the
 * `agents` or `skills` tables, so no organization gains an agent, and the catalog's own planned agents stay as
 * they are (`legacyOnly`).
 */
import { CATALOG, GROWTH_ARCHITECT, RENAMED_AGENTS, SALES_CONVERSION, isAgentLive } from "../../catalog";
import { TOOLS, type ToolSlug } from "../registry";
import { skillFor } from "../skills";
import { ADVISOR_CONTRACTS } from "./advisorContracts";
import { EFFECTS, EXAMPLE_SKILL, exampleContract, existingContracts, inputProblem, outputProblem, type SkillContract } from "./contracts";
import { CHANNEL_SKILL, channelPlanContract } from "./channelPlan";
import { PLANNED_CONTRACTS } from "./plannedContracts";
import { TEST_DOUBLES, type TestDouble } from "./testDoubles";

export const GROUPS = ["coordination", "growth", "consulting", "engineering"] as const;
export type Group = (typeof GROUPS)[number];

export type RoleDefinition = {
  /** Permanent. Never made from the name, and never reused. */
  id: string;
  name: string;
  group: Group;
  sort: number;
  job: string;
  needs: string;
  handsBack: string;
  /** Where the role stops. */
  limits: string;
  /** The existing agent this role is, when there is one. Then `id` is that agent's slug. */
  agentSlug?: string;
  /** The phase that builds or finishes it. */
  phase: string;
};

/**
 * owner: the role's own skill. shared: another role's skill, allowed here with its own tool list. proposed: written
 * down for a later phase. A proposed binding never lets anything run, whatever is stored about it.
 */
export type Basis = "owner" | "shared" | "proposed";
export type Binding = { roleId: string; skillSlug: string; version: number; basis: Basis; tools: readonly ToolSlug[] };

export type Registry = {
  roles: readonly RoleDefinition[];
  contracts: readonly SkillContract[];
  bindings: readonly Binding[];
  /** Not roles: stand-ins for trying a transfer in a synthetic workspace. Never counted or shown among the 14. */
  testDoubles: readonly TestDouble[];
  /** Old slug to the id that took it over. */
  aliases: Readonly<Record<string, string>>;
};

const MARKETER = "campaign-execution";
const nameOf = (slug: string) => CATALOG.find((agent) => agent.slug === slug)!.name;

const ROLES: readonly Omit<RoleDefinition, "sort">[] = [
  { id: "director", name: "Director", group: "coordination", job: "Plans the steps, hands each to a role allowed to do it, and sums up the evidence.", needs: "A goal and a client.", handsBack: "A plan, and what was refused.", limits: "Cannot give a role a skill or tool it does not have.", phase: "07" },
  { id: GROWTH_ARCHITECT, name: nameOf(GROWTH_ARCHITECT), group: "growth", job: "Chooses who to reach, through which channel, with what message, and whether the numbers work.", needs: "Approved research and an offer.", handsBack: "Reports and strategies with their sources.", limits: "Never publishes or contacts anyone.", agentSlug: GROWTH_ARCHITECT, phase: "19" },
  { id: "researcher", name: "Researcher", group: "growth", job: "Researches accounts and markets, each finding linked to its source.", needs: "A question and public sources.", handsBack: "Findings, and what is still unanswered.", limits: "Reads public sources only.", phase: "20" },
  { id: "prospector", name: "Prospector", group: "growth", job: "Checks fit and suppression, then drafts outreach to one person.", needs: "A prospect with a clear suppression check.", handsBack: "A draft for a person to read.", limits: "Never sends.", phase: "20" },
  // One role for making campaigns and, later, running them. The brief calls it Creator; the owner chose to keep Marketer.
  { id: MARKETER, name: nameOf(MARKETER), group: "growth", job: "Drafts content and campaigns from an approved strategy.", needs: "An approved strategy and a brand kit.", handsBack: "Drafts with the claims they make.", limits: "Only drafts. Running an approved campaign is not built, and will need its own permission.", agentSlug: MARKETER, phase: "21" },
  { id: SALES_CONVERSION, name: nameOf(SALES_CONVERSION), group: "growth", job: "Reviews sales calls, and drafts follow-ups and proposals.", needs: "Calls, a CRM and approved offers.", handsBack: "Reviews, drafts and proposals.", limits: "Never sends, sets a price or closes a deal.", agentSlug: SALES_CONVERSION, phase: "14" },
  { id: "analyst", name: "Analyst", group: "consulting", job: "Finds the facts and constraints in discovery, for a person to confirm.", needs: "Transcripts of the client's own calls.", handsBack: "A snapshot of facts, gaps and conflicts.", limits: "Never confirms a fact itself.", phase: "09" },
  { id: "advisor", name: "Advisor", group: "consulting", job: "Models what a change is worth, compares scenarios and prepares the assessment.", needs: "Confirmed facts and an approved baseline.", handsBack: "Estimates, labelled as estimates, and an assessment.", limits: "Never calls an estimate a result, and never sends.", phase: "10" },
  { id: "architect", name: "Architect", group: "consulting", job: "Designs the proposed workflow and says what must be simulated first.", needs: "An approved assessment.", handsBack: "A design and its test cases.", limits: "Changes no live system.", phase: "11" },
  { id: "estimator", name: "Estimator", group: "consulting", job: "Works out scope, cost and margin for a design.", needs: "An approved design.", handsBack: "Hours, costs and margin at a price.", limits: "A person sets the price.", phase: "13" },
  { id: "engineer", name: "Engineer", group: "engineering", job: "Turns an approved design into an implementation package.", needs: "An approved design and estimate.", handsBack: "Tasks and acceptance criteria.", limits: "Deploys nothing.", phase: "16" },
  { id: "inspector", name: "Inspector", group: "engineering", job: "Checks work against its criteria and names missing evidence.", needs: "A package and its criteria.", handsBack: "Met, not met, or no evidence.", limits: "Never inspects its own work.", phase: "17" },
  { id: "coordinator", name: "Coordinator", group: "engineering", job: "Tracks owners, milestones, dependencies and changes of scope.", needs: "An accepted proposal.", handsBack: "A delivery plan and what blocks it.", limits: "Agrees no change of scope.", phase: "15" },
  { id: "monitor", name: "Monitor", group: "engineering", job: "Compares measured performance with the approved baseline.", needs: "A baseline and measurements.", handsBack: "What was measured, and what is unverified.", limits: "Never fills a gap with an estimate.", phase: "18" },
];

/** Existing skills a later phase may let another role use. Their tool lists stay empty until someone decides them. */
const PROPOSED: readonly [roleId: string, skillSlug: string][] = [
  ["director", "task-proposer"],
  ["researcher", "market-intelligence"],
  ["researcher", "landing-page-teardown"],
  ["researcher", "industry-trends"],
  [MARKETER, "creative-production"],
  [MARKETER, "landing-page-build"],
  ["monitor", "growth-diagnostics"],
];

const ownerId = (contract: SkillContract) => ("agentSlug" in contract.owner ? contract.owner.agentSlug : contract.owner.roleId);

function build(): Registry {
  const contracts = [...existingContracts(), ...PLANNED_CONTRACTS, ...ADVISOR_CONTRACTS, exampleContract, channelPlanContract];
  const versionOf = (slug: string) => contracts.find((row) => row.slug === slug)!.version;
  return {
    roles: ROLES.map((role, sort) => ({ ...role, sort })),
    contracts,
    bindings: [
      ...contracts.map((row): Binding => ({ roleId: ownerId(row), skillSlug: row.slug, version: row.version, basis: "owner", tools: row.tools })),
      { roleId: "director", skillSlug: EXAMPLE_SKILL, version: exampleContract.version, basis: "shared", tools: [] },
      ...PROPOSED.map(([roleId, skillSlug]): Binding => ({ roleId, skillSlug, version: versionOf(skillSlug), basis: "proposed", tools: [] })),
    ],
    testDoubles: TEST_DOUBLES,
    aliases: { ...RENAMED_AGENTS, creator: MARKETER },
  };
}

export const REGISTRY: Registry = build();

/** Which bindings a synthetic workspace starts with. Only the harmless examples. */
export const SEEDED_GRANTS = REGISTRY.bindings.filter((row) => row.skillSlug === EXAMPLE_SKILL || row.skillSlug === CHANNEL_SKILL);

export type Lookup<T> = { ok: true; found: T } | { ok: false; reason: "unknown_role" | "ambiguous_alias" | "unknown_skill" | "version_unavailable" | "not_bound" };

const everyone = (registry: Registry): readonly RoleDefinition[] => [...registry.roles, ...registry.testDoubles];

export const isTestDouble = (registry: Registry, id: string) => registry.testDoubles.some((row) => row.id === id);

/** A role or test double by its id, or by an old slug it took over. Follows aliases once each, so a cycle ends in a refusal. */
export function findRole(registry: Registry, id: string): Lookup<RoleDefinition> {
  let current = id;
  for (const seen = new Set<string>(); Object.hasOwn(registry.aliases, current); current = registry.aliases[current]) {
    // A name that is both a role and an alias could mean two things.
    if (seen.has(current) || everyone(registry).some((role) => role.id === current)) return { ok: false, reason: "ambiguous_alias" };
    seen.add(current);
  }
  const found = everyone(registry).filter((role) => role.id === current);
  return found.length === 1 ? { ok: true, found: found[0] } : { ok: false, reason: found.length ? "ambiguous_alias" : "unknown_role" };
}

/** Exactly the version asked for. There is no "latest": a caller that wants another version has to say so. */
export function findContract(registry: Registry, slug: string, version: number): Lookup<SkillContract> {
  const versions = registry.contracts.filter((row) => row.slug === slug);
  if (!versions.length) return { ok: false, reason: "unknown_skill" };
  const found = versions.find((row) => row.version === version);
  return found ? { ok: true, found } : { ok: false, reason: "version_unavailable" };
}

export function findBinding(registry: Registry, roleId: string, slug: string, version: number): Lookup<Binding> {
  const found = registry.bindings.find((row) => row.roleId === roleId && row.skillSlug === slug && row.version === version);
  return found ? { ok: true, found } : { ok: false, reason: "not_bound" };
}

/**
 * active: the role is an agent that is live today and owns at least one skill that runs. Being listed, holding a
 * proposed skill or sharing the example does not make a role active.
 */
export function roleStatus(registry: Registry, role: RoleDefinition): "active" | "planned" {
  if (!role.agentSlug || !isAgentLive({ slug: role.agentSlug })) return "planned";
  const runs = registry.bindings.some((row) => row.roleId === role.id && row.basis === "owner" && registry.contracts.some((contract) => contract.slug === row.skillSlug && contract.version === row.version && contract.handler.kind === "run"));
  return runs ? "active" : "planned";
}

/** Catalog agents that are not one of the 14. They stay in the catalog, unchanged and not counted here. */
export function legacyOnly(registry: Registry = REGISTRY) {
  return CATALOG.filter((agent) => !registry.roles.some((role) => role.agentSlug === agent.slug)).map((agent) => ({ slug: agent.slug, name: agent.name, status: agent.status }));
}

/** Everything that would make the registry ambiguous or let it promise more than the code can do. Empty when sound. */
export function registryProblems(registry: Registry): string[] {
  const out: string[] = [];
  const twice = (label: string, values: string[]) => {
    for (const value of new Set(values.filter((row, index) => values.indexOf(row) !== index))) out.push(`${label} ${value} is used twice.`);
  };
  twice("Role id", everyone(registry).map((row) => row.id));
  twice("Role name", everyone(registry).map((row) => row.name.toLowerCase()));
  twice("Agent", registry.roles.flatMap((row) => row.agentSlug ?? []));
  twice("Contract", registry.contracts.map((row) => `${row.slug}@${row.version}`));
  twice("Binding", registry.bindings.map((row) => `${row.roleId}:${row.skillSlug}@${row.version}`));

  for (const role of registry.roles) {
    if (!/^[A-Z][a-z]+$/.test(role.name)) out.push(`${role.id}'s name is not one word.`);
    if (role.agentSlug && (role.id !== role.agentSlug || !CATALOG.some((agent) => agent.slug === role.agentSlug))) out.push(`${role.id} does not match the agent it says it is.`);
    if (!role.agentSlug && CATALOG.some((agent) => agent.slug === role.id)) out.push(`${role.id} is already another agent's slug.`);
    if (!registry.bindings.some((row) => row.roleId === role.id)) out.push(`${role.id} has no skill.`);
  }
  for (const from of Object.keys(registry.aliases)) {
    if (registry.roles.some((role) => role.id === from) || CATALOG.some((agent) => agent.slug === from)) out.push(`Alias ${from} is also a real id.`);
    const end = findRole(registry, from);
    if (!end.ok) out.push(`Alias ${from} does not lead to one role (${end.reason}).`);
  }
  for (const row of registry.contracts) {
    const name = `${row.slug}@${row.version}`;
    if (!Number.isInteger(row.version) || row.version < 1) out.push(`${name} has no usable version.`);
    if (!registry.roles.some((role) => role.id === ownerId(row))) out.push(`${name} has no owner among the roles.`);
    for (const tool of row.tools) if (!(TOOLS as readonly string[]).includes(tool)) out.push(`${name} names a tool that is not registered: ${tool}.`);
    for (const effect of row.effects) if (!(EFFECTS as readonly string[]).includes(effect)) out.push(`${name} names an effect that does not exist: ${effect}.`);
    if (row.handler.kind === "run") {
      const built = skillFor(row.slug, false);
      if (!built || built.version !== row.version || built.agentSlug !== ownerId(row) || built.tools.join() !== row.tools.join()) out.push(`${name} does not match its skill module.`);
    }
    if (row.handler.kind !== "run" && skillFor(row.slug, false)) out.push(`${name} hides a skill that exists.`);
    const input = inputProblem(row, row.examples.input);
    if (input) out.push(`${name}'s example input: ${input}`);
    const output = outputProblem(row, row.examples.output);
    if (output) out.push(`${name}'s example output: ${output}`);
  }
  for (const row of registry.bindings) {
    const name = `${row.roleId}:${row.skillSlug}@${row.version}`;
    const contract = findContract(registry, row.skillSlug, row.version);
    if (!registry.roles.some((role) => role.id === row.roleId)) out.push(`${name} is for a role that does not exist.`);
    if (!contract.ok) {
      out.push(`${name} is for a skill that does not exist (${contract.reason}).`);
      continue;
    }
    if ((ownerId(contract.found) === row.roleId) !== (row.basis === "owner")) out.push(`${name} is wrong about who owns the skill.`);
    for (const tool of row.tools) if (!contract.found.tools.includes(tool)) out.push(`${name} allows a tool the skill does not declare: ${tool}.`);
  }
  return out;
}
