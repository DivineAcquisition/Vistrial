import { afterEach, describe, expect, it, vi } from "vitest";

import LibraryPage, { metadata as libraryMetadata } from "./library/page";
import EngineeringOsPage, { metadata } from "./page";

/** The page waits for a request; there is none in a test. */
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/components/engineering-os/screen", () => ({ EngineeringOsScreen: () => null }));
vi.mock("@/components/engineering-os/library/screen", () => ({ LibraryScreen: () => null }));

const LOCAL = "http://127.0.0.1:3210";
const set = (flag: string | undefined, backend: string | undefined, pair = backend) => {
  vi.stubEnv("ENGINEERING_OS", flag);
  vi.stubEnv("ENGINEERING_OS_DEPLOYMENT", pair);
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", backend);
};
afterEach(() => vi.unstubAllEnvs());

describe.each([
  ["/app/engineering-os", EngineeringOsPage, metadata],
  ["/app/engineering-os/library", LibraryPage, libraryMetadata],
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
