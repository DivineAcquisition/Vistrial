import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { storyExample, storyRoles } from "@/app/dev/engineering-os/example";
import { EngineeringOsStory } from "@/app/dev/engineering-os/story";
import { EngineeringOsEntry, EngineeringOsProvider } from "./entry";
import type { Id } from "../../../convex/_generated/dataModel";

const page = (state: string) => renderToStaticMarkup(<EngineeringOsStory example={storyExample()} roles={storyRoles()} state={state} theme="light" />);

describe("the Engineering OS page", () => {
  it("says it is synthetic, that the source is unknown and that no saving was measured", () => {
    const html = page("operator");
    for (const words of ["Synthetic workspace", "Meridian Advisory (fictional)", "unknown. Next: ask the client which system the reports live in.", "Estimated capacity value", "$36,400", "Cash savings unverified.", "Next: ask the lead for the due date.", "Next: change the draft, then ask the manager again.", "Mark as reviewed", "Needs a date", "Approval denied"]) expect(html).toContain(words);
  });

  it("gives a reader no button, and a reviewed example none either", () => {
    expect(page("reader")).not.toContain("<button");
    expect(page("reviewed")).not.toContain("<button");
    expect(page("reviewed")).toContain("Reviewed by you");
  });

  it("lists the 14 roles once each, two of them active, with nothing to press", () => {
    const html = page("reader");
    const names = storyRoles().map((role) => role.name);
    expect(names).toHaveLength(14);
    expect(new Set(names).size).toBe(14);
    expect(html.match(/<summary/g)).toHaveLength(14);
    expect(html).toContain("2 of 14 are agents that run today");
    for (const words of ["Coordination", "Consulting", "Not built yet", "Proposed. Not allowed yet", "Example, allowed here"]) expect(html).toContain(words);
    for (const state of ["loading", "denied", "unavailable"]) expect(page(state), state).not.toContain("<summary");
  });

  it("shows nothing of the example while it loads, is refused or cannot be reached", () => {
    for (const state of ["loading", "denied", "unavailable", "empty"]) expect(page(state), state).not.toMatch(/Meridian|\$|status reports/);
    expect(page("denied")).toContain("Not found.");
    expect(page("unavailable")).toContain("not answering");
  });

  it("adds no way in, and asks the backend nothing, where the server did not switch it on", () => {
    // Outside a Convex provider a query would throw, so drawing nothing here also proves none was made.
    const entry = <EngineeringOsEntry workspaceId={"w" as Id<"workspaces">} pathname="/app" />;
    expect(renderToStaticMarkup(entry)).toBe("");
    expect(renderToStaticMarkup(<EngineeringOsProvider on={false}>{entry}</EngineeringOsProvider>)).toBe("");
  });
});
