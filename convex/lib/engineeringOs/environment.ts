/**
 * Whether Engineering OS may exist here at all (docs/engineering-os/isolation.md). Off unless three things agree:
 *
 *  - this deployment is a development one. Convex tells a deployment its own address, so no setting can claim it;
 *  - ENGINEERING_OS is exactly "development";
 *  - ENGINEERING_OS_DEPLOYMENT names this very deployment, so settings copied to another one do nothing there.
 *
 * Production is refused whatever is set. Pure: the backend, the web server and the tests read the same rule.
 */
import { DEV_DEPLOYMENT_URL } from "../authIssuers";

export const ENABLED_VALUE = "development";

/** `npx convex dev` on a person's own machine. */
const LOCAL_DEPLOYMENT = /^http:\/\/127\.0\.0\.1:\d{2,5}$/;

export type EnvironmentDenial = "flag_off" | "flag_invalid" | "deployment_unknown" | "not_development" | "pair_mismatch";
export type EnvironmentDecision = { ok: true; deployment: string } | { ok: false; reason: EnvironmentDenial };

export function isDevelopmentDeployment(url: string): boolean {
  return url === DEV_DEPLOYMENT_URL || LOCAL_DEPLOYMENT.test(url);
}

export function environmentDecision(input: { flag: string | undefined; pairedWith: string | undefined; deployment: string | undefined }): EnvironmentDecision {
  // The deployment first, so production answers the same whatever its settings say.
  if (!input.deployment) return { ok: false, reason: "deployment_unknown" };
  if (!isDevelopmentDeployment(input.deployment)) return { ok: false, reason: "not_development" };
  if (!input.flag) return { ok: false, reason: "flag_off" };
  if (input.flag !== ENABLED_VALUE) return { ok: false, reason: "flag_invalid" };
  if (input.pairedWith !== input.deployment) return { ok: false, reason: "pair_mismatch" };
  return { ok: true, deployment: input.deployment };
}

/** This Convex deployment. Read on every call, so a changed setting counts at once. */
export function backendEnvironment(): EnvironmentDecision {
  return environmentDecision({ flag: process.env.ENGINEERING_OS, pairedWith: process.env.ENGINEERING_OS_DEPLOYMENT, deployment: process.env.CONVEX_CLOUD_URL });
}

/** What any ordinary write, action or agent run says in a synthetic workspace. */
export const SYNTHETIC_WORDS = "This is a synthetic test workspace. Nothing here can be changed, sent or run.";
