import { describe, expect, it } from "vitest";

import { storyLibrary } from "@/app/dev/engineering-os/library/example";
import { agentPath, readFilters, shownAgents, shownSkills, skillPath, writeFilters } from "./filters";

const read = (address: string) => readFilters(new URLSearchParams(address));

describe("the library's address", () => {
  it("comes back the same, whatever is chosen", () => {
    for (const address of ["", "?view=skills", "?show=archived", "?group=growth&state=experimental", "?view=skills&state=active"]) expect(writeFilters(read(address)), address).toBe(address);
  });

  it("ignores what it does not know, so an old or edited link still opens the list", () => {
    expect(read("?view=robots&group=sales&state=broken&show=1")).toEqual({ view: "agents", archived: false, group: null, state: null });
  });

  it("never holds what was searched for", () => {
    expect(Object.keys(read("?q=secret"))).not.toContain("search");
    expect(writeFilters(read("?q=secret"))).toBe("");
  });

  it("names a skill's version in its address", () => {
    expect(skillPath("offer-intelligence@1")).toBe("/app/engineering-os/library/skills/offer-intelligence/1");
    expect(agentPath("growth-architect")).toBe("/app/engineering-os/library/agents/growth-architect");
  });

  it("narrows by group, state and words together, and keeps archived ones apart", () => {
    const data = storyLibrary(true);
    const names = (address: string, search = "") => shownAgents(data, read(address), search).map((row) => row.name);
    expect(names("?show=archived")).toEqual(["Strategist"]);
    expect(names("?group=growth")).not.toContain("Strategist");
    expect(names("?group=consulting", " SCENARIOS ")).toEqual(["Advisor"]);
    expect(names("?group=engineering&state=experimental")).toEqual(["Inspector"]);
    expect(shownSkills(data, read("?view=skills&state=experimental"), "").map((row) => row.slug)).toEqual(["example-report-count", "example-channel-plan"]);
  });
});
