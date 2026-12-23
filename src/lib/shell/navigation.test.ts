import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { STORY_AGENTS } from "@/app/dev/journey-sidebar/fixtures";
import { MAIN_ITEMS, agentTabs } from "./journey";
import { LEFT_OUT, LIBRARY_PATH, currentItem, navigation, type NavItem } from "./navigation";

const APP = join(process.cwd(), "src/app/(product)/app");
const on = navigation({ agents: STORY_AGENTS, engineeringOs: true });
const off = navigation({ agents: STORY_AGENTS, engineeringOs: false });
const flat = (groups: typeof on): NavItem[] => groups.flatMap((group) => group.items.flatMap((item) => [item, ...(item.children ?? [])]));
const at = (path: string, groups = on) => currentItem(groups, path)?.item.id;

describe("the workspace navigation", () => {
  it("has its groups in order, and draws none that is empty", () => {
    expect(on.map((group) => group.id)).toEqual(["primary", "management", "growth", "consulting", "intelligence"]);
    expect(off.map((group) => group.id)).toEqual(["primary", "management", "growth", "intelligence"]);
    expect(on[0].items.map((item) => item.label)).toEqual(["Dashboard", "Approvals & briefing", "Tasks", "Calendar"]);
    expect(on[1].items[0].label).toBe("Agents & Skills");
  });

  it("goes only to pages that exist, each once", () => {
    const items = flat(on);
    expect(new Set(items.map((item) => item.href)).size).toBe(items.length);
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    for (const { href } of items) {
      const parts = href.replace(/^\/app\/?/, "").replace(/^agents\/[^/]+/, "agents/[slug]");
      expect(existsSync(join(APP, parts, "page.tsx")), href).toBe(true);
    }
  });

  it("offers every top-level page there is, or says why not", () => {
    const offered = new Set(flat(on).map((item) => item.href));
    const pages = readdirSync(APP, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync(join(APP, entry.name, "page.tsx")));
    for (const page of pages) expect(offered.has(`/app/${page.name}`) || `/app/${page.name}` in LEFT_OUT, page.name).toBe(true);
    for (const path of Object.keys(LEFT_OUT)) expect(offered.has(path), path).toBe(false);
  });

  it("keeps everything the old sidebar led to for a working agent", () => {
    const offered = new Set(flat(on).map((item) => item.href));
    for (const item of MAIN_ITEMS) expect(offered.has(item.href), item.href).toBe(true);
    for (const agent of STORY_AGENTS.filter((row) => row.status === "live")) for (const tab of agentTabs(agent)) expect(offered.has(tab.href), tab.href).toBe(true);
  });

  it("hides Engineering OS from someone the server says no to", () => {
    expect(flat(off).some((item) => item.href.startsWith("/app/engineering-os"))).toBe(false);
  });

  it("marks one place at a time, for nested pages, old addresses and pages with no row", () => {
    expect(at("/app")).toBe("dashboard");
    expect(at(LIBRARY_PATH)).toBe("library");
    expect(at(`${LIBRARY_PATH}/agents/growth-architect`)).toBe("library");
    expect(at("/app/engineering-os")).toBe("engagement");
    expect(at("/app/agents/growth-architect")).toBe("growth-architect");
    expect(at("/app/agents/growth-architect/work/research/abc")).toBe("growth-architect:research");
    expect(at("/app/agents/sales-conversion/work/calendar")).toBe("calendar");
    expect(at("/app/connections/integrations")).toBe("settings");
    expect(at("/app/leads/123")).toBe("customers");
    // Close is not the same.
    expect(at("/app/leadsheet")).toBeUndefined();
    expect(at("/app/day")).toBeUndefined();
  });

  it("offers no calendar when Dealmaker is not live", () => {
    const planned = STORY_AGENTS.map((agent) => (agent.slug === "sales-conversion" ? { ...agent, status: "planned" as const } : agent));
    expect(flat(navigation({ agents: planned, engineeringOs: true })).some((item) => item.id === "calendar" || item.id === "sales-conversion")).toBe(false);
  });
});
