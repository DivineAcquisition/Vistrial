import { describe, expect, it } from "vitest";

import { PRODUCTION_APP_ORIGIN, PRODUCTION_SITE_ORIGIN } from "@/lib/constants";
import {
  hostnameFromHostHeader,
  isClerkHost,
  isOperatorAppHost,
  resolveSiteOrigin,
} from "@/lib/marketing/hosts";

describe("isOperatorAppHost", () => {
  it("treats only the operator app host as the app", () => {
    expect(isOperatorAppHost(new URL(PRODUCTION_APP_ORIGIN).host)).toBe(true);
    expect(isOperatorAppHost("app.vistrial.io")).toBe(true);
    expect(isOperatorAppHost("vistrial.io")).toBe(false);
    expect(isOperatorAppHost("www.vistrial.io")).toBe(false);
    expect(isOperatorAppHost("localhost:3000")).toBe(false);
    expect(isOperatorAppHost("forsight.vistrial.io")).toBe(false);
    expect(isOperatorAppHost("pulse.vistrial.io")).toBe(false);
  });
});

describe("isClerkHost", () => {
  it("turns sign-in on for the app hosts and leaves the public site alone", () => {
    expect(isClerkHost("app.vistrial.io")).toBe(true);
    expect(isClerkHost("admin.vistrial.io")).toBe(true);
    expect(isClerkHost("localhost:3000")).toBe(true);
    expect(isClerkHost("www.vistrial.io")).toBe(false);
    expect(isClerkHost("vistrial.io")).toBe(false);
  });

  it("opens sign-in on a preview address only with development keys", () => {
    const preview = "vistrial-git-some-branch.vercel.app";
    expect(isClerkHost(preview, "pk_test_abc")).toBe(true);
    for (const key of ["pk_live_abc", "", undefined]) expect(isClerkHost(preview, key), String(key)).toBe(false);
    for (const host of ["vistrial.io", "evil-vercel.app", "vercel.app.evil.com"]) expect(isClerkHost(host, "pk_test_abc"), host).toBe(false);
  });
});

describe("resolveSiteOrigin", () => {
  it("always uses vistrial.io in production", () => {
    expect(resolveSiteOrigin({ nodeEnv: "production" })).toBe(PRODUCTION_SITE_ORIGIN);
    expect(
      resolveSiteOrigin({
        explicit: "https://www.vistrial.io",
        nodeEnv: "production",
      })
    ).toBe(PRODUCTION_SITE_ORIGIN);
    expect(
      resolveSiteOrigin({
        explicit: "https://example.vercel.app",
        nodeEnv: "production",
      })
    ).toBe(PRODUCTION_SITE_ORIGIN);
  });

  it("uses localhost locally unless pointed at the real site", () => {
    expect(resolveSiteOrigin({ nodeEnv: "development" })).toBe("http://localhost:3000");
    expect(
      resolveSiteOrigin({ explicit: "http://localhost:3000", nodeEnv: "development" })
    ).toBe("http://localhost:3000");
    expect(
      resolveSiteOrigin({ explicit: "https://www.vistrial.io/", nodeEnv: "development" })
    ).toBe(PRODUCTION_SITE_ORIGIN);
  });
});

describe("hostnameFromHostHeader", () => {
  it("strips the port", () => {
    expect(hostnameFromHostHeader("localhost:3000")).toBe("localhost");
    expect(hostnameFromHostHeader("vistrial.io")).toBe("vistrial.io");
  });

  it("uses the first host when the header is a list", () => {
    expect(hostnameFromHostHeader("app.vistrial.io, www.vistrial.io")).toBe("app.vistrial.io");
  });
});
