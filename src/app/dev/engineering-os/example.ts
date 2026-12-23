import type { Example } from "@/components/engineering-os/view";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { RoleList } from "@/components/engineering-os/roles";
import { REGISTRY, roleStatus } from "../../../../convex/lib/engineeringOs/registry";
import { FIXTURES, FIXTURE_VERSION, capacityTargetCents } from "../../../../convex/lib/engineeringOs/fixtures";

/** What the backend would send for the seeded example. Read by the server page only, so it is in no public file. */
export function storyExample(): Example {
  const { clientName, engagement } = FIXTURES.meridian;
  const { leads, hoursNow, hoursTarget, rateCents, weeksPerYear } = engagement;
  return {
    id: "story" as Id<"engineeringOsFixtures">,
    clientName,
    statement: engagement.statement,
    sourcePlatform: engagement.sourcePlatform,
    inputs: { leads, hoursNow, hoursTarget, rateCents, weeksPerYear },
    capacityTargetCents: capacityTargetCents(engagement),
    reports: engagement.reports,
    review: null,
    version: FIXTURE_VERSION,
  };
}

/** The roles as an operator sees them in a freshly seeded workspace. */
export function storyRoles(): RoleList["roles"] {
  return REGISTRY.roles.map((role) => ({
    id: role.id,
    name: role.name,
    group: role.group,
    job: role.job,
    limits: role.limits,
    phase: role.phase,
    status: roleStatus(REGISTRY, role),
    skills: REGISTRY.bindings
      .filter((row) => row.roleId === role.id)
      .map((row) => {
        const contract = REGISTRY.contracts.find((item) => item.slug === row.skillSlug && item.version === row.version)!;
        const reason = contract.handler.kind === "none" ? ("planned" as const) : row.basis === "proposed" ? ("proposed_only" as const) : contract.handler.kind === "run" ? ("agent_off" as const) : null;
        return { slug: row.skillSlug, name: contract.name, version: row.version, basis: row.basis, example: contract.exampleOnly === true, available: reason === null, reason };
      }),
  }));
}
