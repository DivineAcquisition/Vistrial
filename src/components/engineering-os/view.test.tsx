import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { storyExample } from "@/app/dev/engineering-os/example";
import { EngineeringOsStory } from "@/app/dev/engineering-os/story";
import { EngineeringOsEntry, EngineeringOsProvider } from "./entry";
import type { Id } from "../../../convex/_generated/dataModel";

const page = (state: string) => renderToStaticMarkup(<EngineeringOsStory example={storyExample()} state={state} theme="light" />);

describe("the Engineering OS page", () => {
  it("says it is synthetic, that the source is unknown and that no saving was measured", () => {
    const html = page("operator");
    for (const words of ["Synthetic workspace", "Meridian Advisory (fictional)", "Unknown. The client has not confirmed it.", "$36,400", "Unverified. Nothing has been measured.", "Mark as reviewed", "Needs a date", "Approval denied"]) expect(html).toContain(words);
  });

  it("gives a reader no button, and a reviewed example none either", () => {
    expect(page("reader")).not.toContain("<button");
    expect(page("reviewed")).not.toContain("<button");
    expect(page("reviewed")).toContain("Reviewed by you");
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
