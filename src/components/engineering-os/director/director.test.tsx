import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { storyDesk, storyEvidence, storyPlan, type DirectorState } from "@/app/dev/engineering-os/director/example";
import { SourceText } from "./evidence";
import { clientLabel } from "./form";
import { DeskView } from "./screen";
import { PlanScreen } from "./view";
import { headline, retryRefusal, why } from "./words";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/os/library", useRouter: () => ({ push: () => undefined }), useSearchParams: () => new URLSearchParams() }));

const nothing = () => undefined;
const page = (state: DirectorState) => renderToStaticMarkup(<PlanScreen data={storyPlan(state)} listHref="/admin/os/library" busy={null} problem={null} onAct={nothing} onOpen={nothing} onRevise={nothing} />);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((match) => text(match[1]).trim());

describe("a plan on the page", () => {
  it("before it starts, shows who does what, what each may read and the most it can use", () => {
    const words = text(page("proposed"));
    for (const said of ["Meridian Advisory (fictional)", "“Prepare my discovery call.”", "Simulation", "Process summary", "Analyst, up to 2 units a try", "Dealmaker, up to 1 unit a try", "After process summary, prior decisions and report checks", "It would use up to 8 units", "Pretend units. Nothing is charged.", "Pretend workers stand in for these roles."]) expect(words.toLowerCase()).toContain(said.toLowerCase());
    expect(buttons(page("proposed"))).toContain("Start the simulation");
  });

  it("when the reports fail, says what is saved and offers exactly that retry", () => {
    const data = storyPlan("partial");
    expect(headline(data)).toBe("Report checks failed. Your process summary and prior decisions are saved.");
    expect(buttons(page("partial"))).toEqual(expect.arrayContaining(["Retry report checks", "Revise the plan", "Cancel"]));
    expect(text(page("partial"))).toMatch(/Used 5 units Left 3 units Limit 8 units/);
    expect(page("partial")).not.toContain("Next decision");
  });

  it("explains a retry the budget does not cover, and offers none", () => {
    const data = storyPlan("budget");
    expect(retryRefusal(data, "budget_too_small")).toBe("Finishing takes 3 units, and 1 is left. The limit is not raised by itself. Revise the plan to set a higher one.");
    expect(buttons(page("budget"))).not.toContain("Retry report checks");
  });

  it("when it is done, leads with the brief, and keeps every step", () => {
    const words = text(page("complete"));
    expect(words.indexOf("Discovery brief")).toBeLessThan(words.indexOf("Steps"));
    for (const said of ["5 team leads spend 5 hours each Friday preparing reports.", "$36,400", "No cash savings or revenue increase has been established.", "It stays denied.", "Where do the report inputs live?", "It has not been shared with the client.", "Attempt 2: finished"]) expect(words).toContain(said);
    expect(buttons(page("complete"))).not.toEqual(expect.arrayContaining(["Start the simulation"]));
  });

  it("shows a reader everything and no way to act", () => {
    expect(buttons(page("reader")).filter((name) => /Start|Retry|Pause|Resume|Cancel|Revise/.test(name))).toEqual([]);
    expect(text(page("reader"))).toContain("takes an operator");
  });

  it("never shows a code, stored data or a hidden name", () => {
    for (const state of ["proposed", "running", "partial", "budget", "paused", "stale", "blocked", "cancelled", "complete"] as const) {
      const words = text(page(state));
      expect(words, state).not.toMatch(/[a-z]+_[a-z]+|simulated-|[{}]|undefined|null|NaN/);
      expect(page(state).match(/role="status"/g), state).toHaveLength(1);
    }
    expect(why("something_new")).toBe("A check stopped it");
  });
});

describe("asking, and opening a source", () => {
  it("asks for a client by name, and tells two of the same name apart", () => {
    const { clients } = storyDesk(true, true);
    const [one, two] = clients.map((row) => clientLabel(row, clients));
    expect(one).not.toBe(two);
    expect(clientLabel(clients[0], [clients[0]])).toBe("Meridian Advisory (fictional)");
    expect(text(renderToStaticMarkup(<DeskView desk={storyDesk(false)} onSubmit={async () => null} />))).toMatch(/Client .*Show me the plan.*Nobody has asked for one yet/);
  });

  it("marks the place a finding rests on, and shows a missing value as missing", () => {
    const html = renderToStaticMarkup(<SourceText data={storyEvidence()} />);
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    const report = { ...storyEvidence(), parts: [{ id: "due", label: "Due", text: null }], part: "due" };
    expect(text(renderToStaticMarkup(<SourceText data={report} />))).toContain("Not given");
  });
});
