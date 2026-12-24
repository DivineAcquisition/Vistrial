import "server-only";

import { environmentDecision, isLiveDeployment, type EnvironmentDecision } from "../../../convex/lib/engineeringOs/environment";

/**
 * Whether this web server may show Engineering OS: the same rule the backend applies to itself, asked about the
 * backend this build talks to. The live site and the live backend go only with each other, so no preview shows live
 * data and the live site shows no other. This only decides what is drawn; the
 * backend checks again on every call. Read when the page is asked for, so a changed setting needs a restart
 * (locally) or a new deployment (a preview).
 */
export function webEnvironment(env: Record<string, string | undefined> = process.env): EnvironmentDecision {
  // Named in full so Next.js puts in the address the browser really uses.
  const deployment = env === process.env ? process.env.NEXT_PUBLIC_CONVEX_URL : env.NEXT_PUBLIC_CONVEX_URL;
  if (deployment && isLiveDeployment(deployment) !== (env.VERCEL_ENV === "production")) return { ok: false, reason: "not_development" };
  return environmentDecision({ flag: env.ENGINEERING_OS, pairedWith: env.ENGINEERING_OS_DEPLOYMENT, deployment });
}
