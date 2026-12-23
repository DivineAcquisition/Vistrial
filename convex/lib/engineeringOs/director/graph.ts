/** Whether a set of steps is a plan that can be carried out, and what may follow what. Pure. */
import { EFFECTS } from "../contracts";
import type { PlanStep, RunStep } from "./shapes";
import { workerFor } from "./simulation";

/** Small on purpose: a plan a person cannot read is not reviewed. */
export const LIMITS = { steps: 12, depth: 6, cap: 10, ceiling: 40, attempts: 3, concurrency: 2, request: 500 } as const;

export type GraphProblem = { code: "no_steps" | "too_many_steps" | "duplicate_key" | "self_dependency" | "unknown_dependency" | "cycle" | "too_deep" | "unknown_handler" | "wrong_role" | "input_not_allowed" | "effect_not_allowed" | "child_plan" | "bad_cap" | "bad_ceiling" | "ceiling_too_small" | "not_one_result"; step?: string };

const whole = (value: number, most: number) => Number.isInteger(value) && value >= 1 && value <= most;

/** Everything wrong with it, the shape of the graph first. Empty when it is sound. */
export function planProblems(plan: { steps: readonly PlanStep[]; sources: readonly { key: string }[]; ceiling: number }): GraphProblem[] {
  const { steps } = plan;
  if (!steps.length) return [{ code: "no_steps" }];
  if (steps.length > LIMITS.steps) return [{ code: "too_many_steps" }];
  const out: GraphProblem[] = [];
  const keys = new Set<string>();
  for (const step of steps) {
    if (keys.has(step.key)) out.push({ code: "duplicate_key", step: step.key });
    keys.add(step.key);
  }
  for (const step of steps) {
    if (step.dependsOn.includes(step.key)) out.push({ code: "self_dependency", step: step.key });
    if (step.dependsOn.some((key) => !keys.has(key))) out.push({ code: "unknown_dependency", step: step.key });
  }
  if (out.length) return out;

  const depth = depths(steps);
  if (!depth) return [{ code: "cycle" }];
  if (Math.max(...depth.values()) > LIMITS.depth) out.push({ code: "too_deep" });

  const readable = new Set(plan.sources.map((row) => row.key));
  const ends = steps.filter((step) => !steps.some((other) => other.dependsOn.includes(step.key)));
  if (ends.length !== 1) out.push({ code: "not_one_result" });
  for (const step of steps) {
    const worker = workerFor(step.skillSlug, step.version);
    if (!worker) out.push({ code: "unknown_handler", step: step.key });
    else if (worker.roleId !== step.roleId) out.push({ code: "wrong_role", step: step.key });
    else if (worker.contract.tools.length || !worker.contract.effects.includes(step.effect)) out.push({ code: "effect_not_allowed", step: step.key });
    if (!(EFFECTS as readonly string[]).includes(step.effect) || step.effect !== "draft") out.push({ code: "effect_not_allowed", step: step.key });
    if (step.inputs.some((key) => !readable.has(key))) out.push({ code: "input_not_allowed", step: step.key });
    // Director sums up at the end. It never hands work to another Director.
    if (step.roleId === "director" && ends[0]?.key !== step.key) out.push({ code: "child_plan", step: step.key });
    if (!whole(step.cap, LIMITS.cap)) out.push({ code: "bad_cap", step: step.key });
  }
  if (!whole(plan.ceiling, LIMITS.ceiling)) out.push({ code: "bad_ceiling" });
  else if (steps.reduce((sum, step) => sum + step.cap, 0) > plan.ceiling) out.push({ code: "ceiling_too_small" });
  return out;
}

/** How far each step is from a start, or null when it goes round in a circle. */
function depths(steps: readonly PlanStep[]): Map<string, number> | null {
  const out = new Map<string, number>();
  while (out.size < steps.length) {
    const next = steps.filter((step) => !out.has(step.key) && step.dependsOn.every((key) => out.has(key)));
    if (!next.length) return null;
    for (const step of next) out.set(step.key, 1 + Math.max(0, ...step.dependsOn.map((key) => out.get(key)!)));
  }
  return out;
}

/** The step and everything that rests on it. */
export function withDescendants(steps: readonly PlanStep[], keys: readonly string[]): Set<string> {
  const out = new Set(keys);
  for (let size = -1; size !== out.size; ) {
    size = out.size;
    for (const step of steps) if (step.dependsOn.some((key) => out.has(key))) out.add(step.key);
  }
  return out;
}

/** Steps nothing holds back but a free worker. */
export function readySteps(steps: readonly PlanStep[], states: readonly RunStep[]): PlanStep[] {
  const state = new Map(states.map((row) => [row.key, row.state]));
  return steps.filter((step) => state.get(step.key) === "waiting" && step.dependsOn.every((key) => state.get(key) === "done"));
}
