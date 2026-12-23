/** How a run is doing, worked out from its steps each time it is asked. Pure. */
import type { Doc } from "../../../_generated/dataModel";
import { withDescendants } from "./graph";
import type { PlanStep, RunStep } from "./shapes";

type Run = Pick<Doc<"engineeringOsRuns">, "control" | "steps" | "charged" | "reserved">;

export type RunStatus = "running" | "paused" | "partial" | "blocked" | "stale" | "cancelled" | "complete";

/**
 * complete and cancelled are final. stale: a source changed under it. partial: something failed and nothing else can go
 * on without a person. blocked: a rule stopped a step, and a retry would not help.
 */
export function statusOf(run: Run, stale: ReadonlySet<string>): RunStatus {
  const has = (state: RunStep["state"]) => run.steps.some((step) => step.state === state);
  if (run.control === "cancelled") return "cancelled";
  if (run.steps.every((step) => step.state === "done")) return "complete";
  if (stale.size) return "stale";
  if (has("running")) return "running";
  if (run.control === "paused") return "paused";
  if (has("blocked")) return "blocked";
  return has("failed") ? "partial" : "running";
}

/** Steps whose inputs are no longer what they were, and everything resting on them. */
export const staleSteps = (steps: readonly PlanStep[], changed: readonly string[]): Set<string> => withDescendants(steps, steps.filter((step) => step.inputs.some((key) => changed.includes(key))).map((step) => step.key));

/** Units not yet spent or held. */
export const remaining = (ceiling: number, run: Pick<Run, "charged" | "reserved">) => ceiling - run.charged - run.reserved;

/** Units one attempt at everything unfinished would take. What is running has its units already. */
export const needed = (steps: readonly PlanStep[], states: readonly RunStep[]) => steps.filter((step) => ["waiting", "failed"].includes(states.find((row) => row.key === step.key)!.state)).reduce((sum, step) => sum + step.cap, 0);

/** What an attempt is charged. A cost nobody can vouch for is the whole cap, and never nothing. */
export function settled(cost: unknown, cap: number): { charged: number; known: boolean } {
  const known = typeof cost === "number" && Number.isInteger(cost) && cost >= 0 && cost <= cap;
  return { charged: known ? cost : cap, known };
}
