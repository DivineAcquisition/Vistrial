import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { EngineeringOsCard } from "@/components/shell/staff-desk";
import type { Id } from "../../../../convex/_generated/dataModel";
import { OpenWorkspaceForm, OsRefused, OsShell, type Desk } from "./views";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/os", useRouter: () => ({ push: () => undefined }) }));

const workspace = (id: string, name: string) => ({ workspaceId: id as Id<"workspaces">, name, role: "member" as const, openUntil: null });
const shell = (desk: Desk) =>
  renderToStaticMarkup(
    <OsShell pathname="/admin/os/library" desk={desk} current={desk.workspaces[0]} onChoose={() => undefined}>
      <h1>The page</h1>
    </OsShell>,
  );

describe("the Engineering OS frame", () => {
  it("leads to its own pages, the admin desk and the app, and offers nothing from the customer app", () => {
    const html = shell({ workspaces: [workspace("a", "Example one")] });
    const links = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(links)).toEqual(new Set(["#workspace-main", "/admin/os", "/admin/os/engagements", "/admin/os/library", "/admin", "/app"]));
    expect(html).toContain("Example one");
    expect(html).not.toContain('aria-label="Choose a workspace"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("offers a choice of workspace only where there is one", () => {
    expect(shell({ workspaces: [workspace("a", "Example one"), workspace("b", "Example two")] })).toContain('aria-label="Choose a workspace"');
  });

  it("says one thing to everyone refused, and never that they are or are not on the team", () => {
    const html = renderToStaticMarkup(<OsRefused onSignOut={() => undefined} />);
    expect(html).toContain("Not found.");
    expect(html).toContain("your team account");
    expect(html).not.toMatch(/Engineering OS|Agents|you are not/i);
  });

  it("says that opening is logged and ends, before anyone opens anything", () => {
    const html = renderToStaticMarkup(<OpenWorkspaceForm name="Example one" saving={false} problem={null} onOpen={() => undefined} />);
    for (const words of ["Open Example one", "Both are logged", "closes by itself", "Open for 4 hours"]) expect(html).toContain(words);
  });

  it("is a link on the admin desk where it is on, and a plain word where it is off", () => {
    expect(renderToStaticMarkup(<EngineeringOsCard on />)).toContain('href="/admin/os"');
    const off = renderToStaticMarkup(<EngineeringOsCard on={false} />);
    expect(off).toContain("Switched off here.");
    expect(off).not.toContain("href");
  });
});
