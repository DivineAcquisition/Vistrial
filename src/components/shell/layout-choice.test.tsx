import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringOsProvider } from "@/components/engineering-os/entry";
import { LayoutChoiceProvider, useLayoutChoice } from "./layout-choice";

function Shown() {
  const { workspace, choose } = useLayoutChoice();
  return `${workspace ? "new" : "older"}${choose ? ", may change" : ""}`;
}
const draw = (team: boolean | undefined, { os = false, stored = null as string | null } = {}) => {
  vi.stubGlobal("window", { localStorage: { getItem: () => stored, setItem: () => undefined, removeItem: () => undefined } });
  return renderToStaticMarkup(
    <EngineeringOsProvider on={os}>
      <LayoutChoiceProvider team={team}>
        <Shown />
      </LayoutChoiceProvider>
    </EngineeringOsProvider>,
  );
};
afterEach(() => vi.unstubAllGlobals());

describe("which layout a person gets", () => {
  it.each<[string, boolean | undefined, { os?: boolean; stored?: string | null }, string]>([
    ["a customer", false, {}, "older"],
    ["a customer whose browser says otherwise", false, { stored: "new" }, "older"],
    ["the team", true, {}, "new, may change"],
    ["the team, having gone back", true, { stored: "older" }, "older, may change"],
    ["anyone, before the server has answered", undefined, {}, "older"],
    ["the team, before it has answered, in a browser that knows them", undefined, { stored: "new" }, "new, may change"],
    ["anyone where Engineering OS is switched on", false, { os: true }, "new"],
  ])("%s", (_, team, options, shown) => {
    expect(draw(team, options)).toBe(shown);
  });

  it("is the older one outside any provider", () => {
    expect(renderToStaticMarkup(<Shown />)).toBe("older");
  });
});
