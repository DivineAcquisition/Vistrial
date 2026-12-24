/**
 * Whether Engineering OS may exist here at all (docs/engineering-os/isolation.md).
 *
 * On the live deployment it is on, for the Vistrial team's own use (the owner's decision, 2026-12-24), until
 * ENGINEERING_OS is set to "off" there. This opens the door and nothing behind it: still only Platform Admins, only
 * workspaces that carry the seed's marker, and nothing in those can be sent, charged or run.
 *
 * Anywhere else it is off unless three things agree:
 *
 *  - this deployment is a development one. Convex tells a deployment its own address, so no setting can claim it;
 *  - ENGINEERING_OS is exactly "development";
 *  - ENGINEERING_OS_DEPLOYMENT names this very deployment, so settings copied to another one do nothing there.
 *
 * Every other deployment is refused whatever is set. Pure: the backend, the web server and the tests read the same rule.
 */
import { DEV_DEPLOYMENT_URL, PRODUCTION_DEPLOYMENT_URL } from "../authIssuers";

export const ENABLED_VALUE = "development";
/** Turns it off on the live deployment, at once and without a release. */
export const OFF_VALUE = "off";

/** `npx convex dev` on a person's own machine. */
const LOCAL_DEPLOYMENT = /^http:\/\/127\.0\.0\.1:\d{2,5}$/;

export type EnvironmentDenial = "flag_off" | "flag_invalid" | "deployment_unknown" | "not_development" | "pair_mismatch";
export type EnvironmentDecision = { ok: true; deployment: string } | { ok: false; reason: EnvironmentDenial };

export function isDevelopmentDeployment(url: string): boolean {
  return url === DEV_DEPLOYMENT_URL || LOCAL_DEPLOYMENT.test(url);
}

/** Convex tells a deployment its own address, so nothing else can claim to be the live one. */
export const isLiveDeployment = (url: string): boolean => url === PRODUCTION_DEPLOYMENT_URL;

export function environmentDecision(input: { flag: string | undefined; pairedWith: string | undefined; deployment: string | undefined }): EnvironmentDecision {
  if (!input.deployment) return { ok: false, reason: "deployment_unknown" };
  if (isLiveDeployment(input.deployment)) return input.flag === OFF_VALUE ? { ok: false, reason: "flag_off" } : { ok: true, deployment: input.deployment };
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
