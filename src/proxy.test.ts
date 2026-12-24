import { NextRequest, type NextFetchEvent } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: (handler: (auth: () => Promise<typeof session>, request: NextRequest) => unknown) => (request: NextRequest) => handler(async () => session, request),
}));

import proxy from "./proxy";

const ask = async (url: string) => {
  const response = (await proxy(new NextRequest(url, { headers: { host: new URL(url).host } }), {} as NextFetchEvent)) as Response;
  return { status: response.status, to: response.headers.get("location"), says: response.status === 404 ? await response.text() : null };
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk_test_invented");
  vi.stubEnv("CLERK_SECRET_KEY", "invented");
  session.userId = null;
});
afterEach(() => vi.unstubAllEnvs());

describe("the team's address", () => {
  it("is not found to anyone signed out, on every page and whichever address they ask at", async () => {
    for (const url of ["https://admin.vistrial.io/admin", "https://admin.vistrial.io/admin/submissions", "https://admin.vistrial.io/admin/os/library", "https://app.vistrial.io/admin"]) expect(await ask(url), url).toEqual({ status: 404, to: null, says: "Not found." });
    expect((await ask("https://admin.vistrial.io/")).to).toBe("https://admin.vistrial.io/admin");
  });

  it("has no sign-in of its own: that is on the app", async () => {
    for (const path of ["/sign-in", "/sign-up", "/sign-in?redirect_url=https://evil.example"]) expect((await ask(`https://admin.vistrial.io${path}`)).to, path).toBe("https://app.vistrial.io/sign-in");
  });

  it("lets a signed-in person through to the page, which asks the server whether they are on the team", async () => {
    session.userId = "user_1";
    expect(await ask("https://admin.vistrial.io/admin")).toMatchObject({ status: 200, to: null });
  });

  it("leaves the app as it was: signed out, it leads to sign-in and back", async () => {
    expect((await ask("https://app.vistrial.io/app/leads")).to).toBe("https://app.vistrial.io/sign-in?redirect_url=%2Fapp%2Fleads");
    expect((await ask("https://app.vistrial.io/sign-in")).status).toBe(200);
  });
});
