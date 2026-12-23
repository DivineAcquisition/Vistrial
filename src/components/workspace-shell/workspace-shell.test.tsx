import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { STORY_AGENTS } from "@/app/dev/journey-sidebar/fixtures";
import { navigation, osNavigation } from "@/lib/shell/navigation";
import { NavView } from "./nav-view";
import { ShellFrame } from "./workspace-shell";

vi.mock("next/navigation", () => ({ usePathname: () => "/app", useRouter: () => ({ push: () => undefined }) }));

const groups = navigation({ agents: STORY_AGENTS, counts: { dashboard: 4, tasks: 120 } });
const frame = (pathname: string, list = groups) =>
  renderToStaticMarkup(
    <ShellFrame groups={list} pathname={pathname} client="Meridian Advisory (fictional)" scope={() => null} foot={() => null} search={() => null}>
      <h1>The page</h1>
    </ShellFrame>,
  );

describe("the workspace shell", () => {
  it("starts with a way past the menu, has one main area, and one current place", () => {
    const html = frame("/admin/os/library/agents/advisor", osNavigation());
    expect(html.indexOf("Skip to content")).toBeLessThan(html.indexOf("<aside"));
    expect(html.match(/<main/g)).toHaveLength(1);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page"[^>]*href="[^"]*library"|href="[^"]*library"[^>]*aria-current="page"/);
    expect(html).toContain("Meridian Advisory (fictional)");
  });

  it("asks for no search where there is none to offer", () => {
    const html = renderToStaticMarkup(
      <ShellFrame groups={osNavigation()} pathname="/admin/os" client={null} scope={() => null} foot={() => null}>
        <h1>The page</h1>
      </ShellFrame>,
    );
    expect(html).not.toContain("Search");
    expect(html).not.toContain("Ask Vistrial");
  });

  it("opens the agent you are in and no other", () => {
    const html = renderToStaticMarkup(<NavView groups={groups} pathname="/app/agents/growth-architect/work/offers" />);
    expect(html).toContain("Hide Strategist&#x27;s pages");
    expect(html).toContain("Show Dealmaker&#x27;s pages");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("reads counts out in words, and gives every icon on the narrow rail a name", () => {
    expect(renderToStaticMarkup(<NavView groups={groups} pathname="/app" />)).toContain("99+<span class=\"sr-only\"> proposed</span>");
    const rail = renderToStaticMarkup(<NavView groups={groups} pathname="/app/agents/growth-architect/work/offers" collapsed />);
    const links = rail.match(/<a [^>]*>/g)!;
    expect(links.length).toBeGreaterThan(10);
    for (const link of links) expect(link).toMatch(/aria-label="[^"]+"/);
    expect(rail).toContain('aria-label="Tasks, 120 proposed"');
    // The agent stands for its pages there.
    expect(rail.match(/aria-current="page"/g)).toHaveLength(1);
  });
});
