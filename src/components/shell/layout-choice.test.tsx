import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminLink, EngineeringOsLink, EngineeringOsProvider } from "@/components/engineering-os/entry";
import { LayoutChoiceProvider, useLayoutChoice } from "./layout-choice";

function Shown() {
  const { workspace, choose } = useLayoutChoice();
  return `${workspace ? "new" : "older"}${choose ? ", may change" : ""}`;
}
const draw = (team: boolean | undefined, { os = false, stored = null as string | null, host = "localhost:3000", admin = true } = {}, what = <Shown />) => {
  vi.stubGlobal("window", { location: { host }, localStorage: { getItem: () => stored, setItem: () => undefined, removeItem: () => undefined } });
  return renderToStaticMarkup(
    <EngineeringOsProvider on={os}>
      <LayoutChoiceProvider team={team} engineeringOs={admin}>
        {what}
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
    ["a customer where Engineering OS is switched on", false, { os: true }, "older"],
  ])("%s", (_, team, options, shown) => {
    expect(draw(team, options)).toBe(shown);
  });

  it("gives the way to the admin desk to the team only, in either layout, wherever Engineering OS is", () => {
    const link = <AdminLink />;
    expect(draw(true, {}, link)).toContain('href="/admin"');
    expect(draw(true, { stored: "older", admin: false, host: "app.vistrial.io" }, link)).toContain('href="https://admin.vistrial.io/admin"');
    expect(draw(false, { stored: "new" }, link)).toBe("");
    expect(draw(undefined, {}, link)).toBe("");
  });

  it("gives the way to Engineering OS to the team only, and only where it is on", () => {
    const link = <EngineeringOsLink />;
    expect(draw(true, { os: true }, link)).toContain('href="/admin/os"');
    expect(draw(true, { os: true, stored: "older" }, link)).toContain('href="/admin/os"');
    expect(draw(true, { os: true, host: "app.vistrial.io" }, link)).toContain('href="https://admin.vistrial.io/admin/os"');
    expect(draw(false, { os: true }, link)).toBe("");
    expect(draw(false, { os: true, stored: "new" }, link)).toBe("");
    expect(draw(true, { os: false }, link)).toBe("");
    // Support staff are on the team too.
    expect(draw(true, { os: true, admin: false }, link)).toBe("");
  });

  it("is the older one outside any provider", () => {
    expect(renderToStaticMarkup(<Shown />)).toBe("older");
  });
});
