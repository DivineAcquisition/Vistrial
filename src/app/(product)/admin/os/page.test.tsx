import { afterEach, describe, expect, it, vi } from "vitest";

import AgentDetailPage from "./library/agents/[id]/page";
import LibraryLayout from "./library/layout";
import LibraryPage, { metadata as libraryMetadata } from "./library/page";
import ResultDetailPage from "./library/results/[id]/page";
import SkillDetailPage from "./library/skills/[slug]/[version]/page";
import TransferDetailPage from "./library/transfers/[id]/page";
import OsLayout from "./layout";
import EngineeringOsPage, { metadata } from "./page";

/** The page waits for a request; there is none in a test. */
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/components/engineering-os/frame/os-frame", () => ({ OsFrame: () => null }));
vi.mock("@/components/engineering-os/screen", () => ({ EngineeringOsScreen: () => null }));
vi.mock("@/components/engineering-os/library/screen", () => ({ LibraryList: () => null, ItemPage: () => null, ResultPage: () => null, TransferPage: () => null }));
vi.mock("@/components/engineering-os/library/provider", () => ({ LibraryProvider: () => null }));

const LOCAL = "http://127.0.0.1:3210";
const set = (flag: string | undefined, backend: string | undefined, pair = backend) => {
  vi.stubEnv("ENGINEERING_OS", flag);
  vi.stubEnv("ENGINEERING_OS_DEPLOYMENT", pair);
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", backend);
};
afterEach(() => vi.unstubAllEnvs());

describe.each([
  ["/admin/os", EngineeringOsPage, metadata],
  ["/admin/os/library", LibraryPage, libraryMetadata],
] as const)("%s", (_, Page, meta) => {
  it("is a missing page unless this server is switched on for the backend it uses", async () => {
    for (const [flag, backend, pair] of [[undefined, LOCAL], ["false", LOCAL], ["development", undefined], ["development", LOCAL, "https://calm-spider-678.convex.cloud"], ["development", "https://confident-meerkat-429.convex.cloud"]] as const) {
      set(flag, backend, pair);
      await expect(Page(), `${flag} ${backend}`).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    }
    set("development", LOCAL);
    vi.stubEnv("VERCEL_ENV", "production");
    await expect(Page()).rejects.toThrow("404");
  });

  it("opens when it is, and holds no example of its own", async () => {
    set("development", LOCAL);
    expect(JSON.stringify(await Page())).not.toMatch(/Meridian/);
    expect(meta.robots).toEqual({ index: false, follow: false });
  });
});

describe("the pages inside the library", () => {
  const id = Promise.resolve({ id: "growth-architect" });
  const inside: [string, () => Promise<unknown>][] = [
    ["frame", () => OsLayout({ children: null })],
    ["layout", () => LibraryLayout({ children: null })],
    ["agent", () => AgentDetailPage({ params: id })],
    ["skill", () => SkillDetailPage({ params: Promise.resolve({ slug: "example-channel-plan", version: "1" }) })],
    ["result", () => ResultDetailPage({ params: id })],
    ["transfer", () => TransferDetailPage({ params: id })],
  ];

  it("are each a missing page when this server is off, whatever is typed", async () => {
    set(undefined, LOCAL);
    for (const [name, page] of inside) await expect(page(), name).rejects.toThrow("404");
  });

  it("open when it is on, and give a skill's address back as its key", async () => {
    set("development", LOCAL);
    for (const [, page] of inside) await page();
    expect(JSON.stringify(await inside[3][1]())).toContain('"id":"example-channel-plan@1"');
  });
});
