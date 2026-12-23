import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { storyAgent, storyLibrary, storyPreview, storyTransfer } from "@/app/dev/engineering-os/library/example";
import { LibraryStory } from "@/app/dev/engineering-os/library/story";

const draw = (state: string) => {
  const transfer = state === "candidate" || state === "passed" || state === "failed" ? storyTransfer(state) : null;
  return renderToStaticMarkup(<LibraryStory state={state} theme="light" library={storyLibrary(state === "archived")} transfer={transfer} preview={storyPreview} agent={storyAgent()} />).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
};

describe("the Agents & Skills screen", () => {
  it("lists the 14 once each, the test doubles apart, and names the four others without a row", () => {
    const html = draw("agents");
    for (const name of ["Director", "Strategist", "Marketer", "Dealmaker", "Advisor", "Monitor"]) expect(html.split(`>${name}</span>`), name).toHaveLength(2);
    expect(html.match(/<li><button/g)).toHaveLength(16);
    expect(html).toContain("Not agents, and not among the 14.");
    expect(html).toContain("Starter, Keeper, Expander and Operator. Planned there");
    expect(html).not.toContain("Creator");
  });

  it("says plainly what a skill lacks", () => {
    const html = draw("skills");
    expect(html).toContain("Solve break-even, version 1");
    expect(html).toContain("Not built · Needs no tools");
    expect(html).toContain("Built. Never runs in a test workspace");
  });

  it("keeps archived ones behind their filter, with words for an empty list", () => {
    expect(draw("agents")).toContain("Archived (0)");
    expect(draw("archived").match(/<li><button/g)).toHaveLength(1);
    expect(draw("empty")).toContain("Nothing is archived.");
    expect(draw("noResults")).toContain("Nothing matches that.");
  });

  it("shows nothing while loading, when refused, or with no backend", () => {
    for (const state of ["loading", "denied", "unavailable"]) expect(draw(state), state).not.toContain("Strategist");
    expect(draw("denied")).toContain("Not found.");
  });

  it("names an unknown version as unknown, a stop by its reason, and why a move is closed", () => {
    const html = draw("agent");
    expect(html).toContain("Version was not recorded");
    expect(html).toContain("The agent was archived.");
    expect(html).toContain("A share or transfer of it is under way.");
    expect(html).not.toMatch(/agent_archived|undefined/);
  });

  it("reviews an archive: what stops, what carries on, and a button that cannot be pressed yet", () => {
    const html = draw("review");
    for (const words of ["3 queued: blocked, and never picked up again.", "1 running: may finish into history", "Paused: Monday channel plan.", "Careful planner may still use Example channel plan.", "I have read what this changes."]) expect(html).toContain(words);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Archive Strategist/);
  });

  it("puts both results side by side, marks what differs in words, and offers approval only for a match", () => {
    const failed = draw("failed");
    expect(failed).toContain("8 clicks were counted as held qualified conversations.");
    expect(failed).toContain("Differs");
    expect(failed).not.toContain("Make Click counter the owner");
    const passed = draw("passed");
    expect(passed).toContain("2 places use different words, which is allowed.");
    expect(passed).toContain("Different words");
    expect(passed).toContain("Make Careful planner the owner");
    for (const html of [failed, passed]) {
      expect(html).toContain("$250");
      expect(html).toContain("None. There is nothing to base one on");
    }
    expect(draw("candidate")).toContain("Run the comparison");
  });
});
