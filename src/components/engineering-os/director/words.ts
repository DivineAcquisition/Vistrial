import type { FunctionReturnType } from "convex/server";

import type { StatusIcon } from "@/components/ui/status-badge";
import type { Tone } from "@/components/ui/tone";
import type { api } from "../../../../convex/_generated/api";
import { list, reasonWords } from "../library/words";

export type Desk = FunctionReturnType<typeof api.engineeringOsDirector.desk>;
export type PlanView = FunctionReturnType<typeof api.engineeringOsDirector.view>;
export type StepView = PlanView["steps"][number];
export type EvidenceView = FunctionReturnType<typeof api.engineeringOsDirector.evidence>;
type Status = NonNullable<PlanView["run"]>["status"] | "proposed";
type Badge = { label: string; tone: Tone; icon: StatusIcon };

export const STATUS: Record<Status, Badge> = {
  proposed: { label: "To review", tone: "neutral", icon: "waiting" },
  running: { label: "Running", tone: "brand", icon: "running" },
  paused: { label: "Paused", tone: "warning", icon: "stopped" },
  partial: { label: "Partly done", tone: "warning", icon: "failed" },
  blocked: { label: "Blocked", tone: "critical", icon: "stopped" },
  stale: { label: "Out of date", tone: "warning", icon: "failed" },
  cancelled: { label: "Cancelled", tone: "neutral", icon: "stopped" },
  complete: { label: "Complete", tone: "good", icon: "done" },
};

const STEP: Record<NonNullable<StepView["state"]>, Badge> = {
  waiting: { label: "Waiting", tone: "neutral", icon: "waiting" },
  running: { label: "Running", tone: "brand", icon: "running" },
  done: { label: "Done", tone: "good", icon: "done" },
  failed: { label: "Failed", tone: "critical", icon: "failed" },
  blocked: { label: "Blocked", tone: "critical", icon: "stopped" },
  cancelled: { label: "Cancelled", tone: "neutral", icon: "stopped" },
};
export const stepBadge = (step: StepView): Badge | null => (step.state === null ? null : step.stale && step.state !== "cancelled" ? STATUS.stale : STEP[step.state]);

export const ATTEMPT: Record<StepView["attempts"][number]["state"], string> = { running: "Running", succeeded: "Finished", failed: "Failed", expired: "Interrupted", cancelled: "Cancelled", discarded: "Not kept" };

const REASON: Record<string, string> = {
  source_read_failed: "A source could not be read",
  interrupted: "The work was interrupted before it finished",
  invalid_output: "The result did not have the right shape",
  evidence_missing: "The result pointed to something that is not in the sources",
  cost_unknown: "Nobody could say what it cost, so its full limit was used",
  worker_failed: "The work stopped unexpectedly",
  invalid_input: "What it was handed did not have the right shape",
  source_missing: "A source it needs is gone",
  source_changed: "A source changed after this plan was made",
  budget_too_small: "There are not enough units left",
  too_many_attempts: "It has been tried as often as is allowed",
  plan_superseded: "There is a newer version of this plan",
  plan_changed: "The plan changed since you read it",
  invalid_plan: "This plan can no longer be carried out",
  unknown_handler: "There is nothing here that can do this step",
  approval_missing: "It waits for an approval",
  approval_denied: "The approval was refused",
  approval_expired: "The approval has run out",
  run_paused: "The simulation is paused",
  run_cancelled: "The simulation was cancelled",
  run_busy: "Work is still under way. Pause it, or wait a moment",
  not_running: "It is not running",
  not_paused: "It is not paused",
  engagement_closed: "Its engagement is closed",
  made_for_another: "It was made for another engagement",
  not_failed: "There is nothing to try again",
  already_retried: "That was already tried again",
  ceiling_too_small: "That is fewer units than one try at every step",
  bad_ceiling: "Units are a whole number, from 1 to 40",
};
/** Never a code: one without words here is still shown as a stop. */
export const why = (code: string) => REASON[code] ?? reasonWords(code);

export const lower = (title: string) => title.replace(/^./, (letter) => letter.toLowerCase());
const titles = (steps: StepView[]) => list(steps.map((step) => lower(step.title)));
export const retryLabel = (step: Pick<StepView, "title">) => `Retry ${lower(step.title)}`;
export const units = (count: number) => `${count} ${count === 1 ? "unit" : "units"}`;

/** What happened, in one or two sentences, and what that leaves. */
export function headline(data: PlanView): string {
  const { run, steps } = data;
  if (!run) return data.can.start?.ok === false ? `This plan cannot start. ${why(data.can.start.reason ?? "")}.` : `Nothing has started. It would use up to ${units(data.ceiling)}, and these are pretend units.`;
  const done = steps.filter((step) => step.state === "done");
  const kept = done.length ? ` Your ${titles(done)} ${done.length === 1 && !/s$/.test(done[0].title) ? "is" : "are"} saved.` : "";
  const of = (state: StepView["state"]) => steps.filter((step) => step.state === state);
  switch (run.status) {
    case "complete":
      return data.sources.some((row) => row.changed) ? "The brief is ready. A source has changed since it was made, so it may be out of date." : "The brief is ready. It is an internal draft, and nothing was sent.";
    case "cancelled":
      return `The simulation was cancelled.${kept} To start over, revise the plan.`;
    case "stale":
      return `A source changed after this plan was made, so it cannot go on.${kept} Revise the plan to use what changed.`;
    case "paused":
      return `The simulation is paused${run.pausedReason ? `. ${why(run.pausedReason)}` : ""}.${kept}`;
    case "blocked":
      return `${of("blocked").map((step) => `${step.title} was stopped. ${why(step.reason ?? "")}.`).join(" ")}${kept}`;
    case "partial":
      return `${list(of("failed").map((step, index) => (index ? lower(step.title) : step.title)))} failed.${kept}`;
    default:
      return of("running").length ? `Working on ${titles(of("running"))}.` : "Starting.";
  }
}

/** Why a failed step cannot be tried again, with the numbers when it is the budget. */
export function retryRefusal(data: PlanView, reason: string): string {
  if (reason !== "budget_too_small" || !data.run) return `${why(reason)}.`;
  return `Finishing takes ${units(data.run.needed)}, and ${data.run.remaining} ${data.run.remaining === 1 ? "is" : "are"} left. The limit is not raised by itself. Revise the plan to set a higher one.`;
}
