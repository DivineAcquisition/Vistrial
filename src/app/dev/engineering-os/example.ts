import type { Example } from "@/components/engineering-os/view";
import type { Id } from "../../../../convex/_generated/dataModel";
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
