import { describe, expect, it } from "vitest";

import { DEV_DEPLOYMENT_URL } from "../../../convex/lib/authIssuers";
import { webEnvironment } from "./environment";

const LOCAL = "http://127.0.0.1:3210";
const on = { ENGINEERING_OS: "development", ENGINEERING_OS_DEPLOYMENT: LOCAL, NEXT_PUBLIC_CONVEX_URL: LOCAL };
const why = (env: Record<string, string | undefined>) => {
  const decision = webEnvironment(env);
  return decision.ok ? "on" : decision.reason;
};

describe("whether this web server may show Engineering OS", () => {
  it("needs the exact flag, paired with the backend the browser uses", () => {
    expect(why(on)).toBe("on");
    expect(why({ ...on, ENGINEERING_OS: undefined })).toBe("flag_off");
    expect(why({ ...on, ENGINEERING_OS: "true" })).toBe("flag_invalid");
    expect(why({ ...on, NEXT_PUBLIC_CONVEX_URL: undefined })).toBe("deployment_unknown");
    expect(why({ ...on, NEXT_PUBLIC_CONVEX_URL: DEV_DEPLOYMENT_URL })).toBe("pair_mismatch");
  });

  it("allows a preview only when it is paired with the development backend", () => {
    const preview = { ...on, VERCEL_ENV: "preview", ENGINEERING_OS_DEPLOYMENT: DEV_DEPLOYMENT_URL, NEXT_PUBLIC_CONVEX_URL: DEV_DEPLOYMENT_URL };
    expect(why(preview)).toBe("on");
    expect(why({ ...preview, NEXT_PUBLIC_CONVEX_URL: "https://confident-meerkat-429.convex.cloud", ENGINEERING_OS_DEPLOYMENT: "https://confident-meerkat-429.convex.cloud" })).toBe("not_development");
    // NODE_ENV and a preview address prove nothing on their own.
    expect(why({ NODE_ENV: "development", VERCEL_ENV: "preview", VERCEL_URL: "x.vercel.app" })).toBe("deployment_unknown");
  });

  it("refuses production whatever else is set", () => {
    expect(why({ ...on, VERCEL_ENV: "production" })).toBe("not_development");
  });
});
