import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { FIXTURES, capacityTargetCents } from "../../../../convex/lib/engineeringOs/fixtures";
import { Blocks, readBlocks } from "./blocks";
import { capacityBlocks } from "./capacity";

const { engagement } = FIXTURES.meridian;
const draw = (value: unknown) => renderToStaticMarkup(<Blocks value={value} />);

describe("a result made of blocks", () => {
  it("shows the reporting example with its arithmetic, as an estimate, and claims no saving", () => {
    const html = draw(capacityBlocks(engagement, capacityTargetCents(engagement)));
    for (const words of ["25 hours", "5 hours", "20 hours", "1 hour<", "Estimated capacity value", "$36,400", "a year", "20 hours × $35 an hour × 52 weeks", "An estimate.", "Cash savings unverified."]) expect(html, words).toContain(words);
    expect(html).not.toMatch(/revenue|profit|saved/i);
  });

  it("draws markup and script as the words they are", () => {
    const html = draw([{ kind: "text", text: '<img src=x onerror="alert(1)"><script>alert(1)</script>' }]);
    expect(html).not.toMatch(/<img|<script/);
    expect(html).toContain("&lt;script&gt;");
  });

  it.each<[string, unknown]>([
    ["a kind it does not have", [{ kind: "html", html: "<b>x</b>" }]],
    ["a field nobody allowed, such as a private margin", [{ kind: "text", text: "Fine", internalMargin: 0.75 }]],
    ["a figure with no source", [{ kind: "figures", figures: [{ label: "x", value: "1", basis: "measured" }] }]],
    ["a figure that will not say how sure it is", [{ kind: "figures", figures: [{ label: "x", value: "1", basis: "certain", source: "y" }] }]],
    ["something that is not a list", { kind: "text", text: "x" }],
  ])("shows none of it when there is %s", (_, value) => {
    expect(readBlocks(value).ok).toBe(false);
    expect(draw(value)).toContain("could not be read, so none of it is shown");
  });

  it("says a missing figure is missing, never zero", () => {
    const html = draw([{ kind: "figures", figures: [{ label: "Margin", value: null, basis: "unverified", source: "Not given." }] }, { kind: "comparison", caption: "c", beforeLabel: "b", afterLabel: "a", rows: [{ label: "r", before: null, after: "0" }] }]);
    expect(html).toContain("Not known yet");
    expect(html).toContain("Not known");
  });
});
