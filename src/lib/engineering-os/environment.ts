import "server-only";

import { environmentDecision, type EnvironmentDecision } from "../../../convex/lib/engineeringOs/environment";

/**
 * Whether this web server may show Engineering OS: the same rule the backend applies to itself, asked about the
 * backend this build talks to. A production web deployment is refused first. This only decides what is drawn; the
 * backend checks again on every call. Read when the page is asked for, so a changed setting needs a restart
 * (locally) or a new deployment (a preview).
 */
export function webEnvironment(env: Record<string, string | undefined> = process.env): EnvironmentDecision {
  if (env.VERCEL_ENV === "production") return { ok: false, reason: "not_development" };
  return environmentDecision({
    flag: env.ENGINEERING_OS,
    pairedWith: env.ENGINEERING_OS_DEPLOYMENT,
    // Named in full so Next.js puts in the address the browser really uses.
    deployment: env === process.env ? process.env.NEXT_PUBLIC_CONVEX_URL : env.NEXT_PUBLIC_CONVEX_URL,
  });
}
