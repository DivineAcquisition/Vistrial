import type { FunctionReturnType } from "convex/server";

import type { StatusIcon } from "@/components/ui/status-badge";
import type { Tone } from "@/components/ui/tone";
import type { api } from "../../../../convex/_generated/api";

export type Library = FunctionReturnType<typeof api.engineeringOsLibrary.library>;
export type AgentRow = Library["agents"][number];
export type SkillRow = Library["skills"][number];
export type AgentDetail = FunctionReturnType<typeof api.engineeringOsLibrary.agent>;
export type SkillDetail = FunctionReturnType<typeof api.engineeringOsLibrary.skill>;
export type Preview = FunctionReturnType<typeof api.engineeringOsLibrary.preview>;
export type Output = FunctionReturnType<typeof api.engineeringOsLibrary.output>;
export type TransferDetail = FunctionReturnType<typeof api.engineeringOsLibrary.transfer>;
export type Work = AgentDetail["work"][number];
export type State = AgentRow["state"];

type Badge = { label: string; tone: Tone; icon: StatusIcon };

export const STATE: Record<State, Badge & { means: string }> = {
  available: { label: "Available", tone: "neutral", icon: "idle", means: "Here to look at. It does no work." },
  experimental: { label: "Experimental", tone: "warning", icon: "idle", means: "Simulation in a test workspace only." },
  active: { label: "Active", tone: "good", icon: "done", means: "May work, if every other check passes each time." },
  archived: { label: "Archived", tone: "neutral", icon: "stopped", means: "History only. It starts nothing new." },
  deprecated: { label: "Deprecated", tone: "critical", icon: "stopped", means: "Not for new use. Its replacement is named." },
};

export const WORK: Record<Work["status"], Badge> = {
  queued: { label: "Queued", tone: "neutral", icon: "waiting" },
  running: { label: "Running", tone: "brand", icon: "running" },
  done: { label: "Done", tone: "good", icon: "done" },
  blocked: { label: "Blocked", tone: "warning", icon: "stopped" },
  failed: { label: "Failed", tone: "critical", icon: "failed" },
};

export const TRANSFER: Record<TransferDetail["status"], Badge> = {
  candidate: { label: "Not compared yet", tone: "neutral", icon: "waiting" },
  passed: { label: "Matched. Needs a decision", tone: "warning", icon: "waiting" },
  failed: { label: "Refused", tone: "critical", icon: "failed" },
  committed: { label: "Done", tone: "good", icon: "done" },
  cancelled: { label: "Cancelled", tone: "neutral", icon: "stopped" },
  reversed: { label: "Reversed", tone: "neutral", icon: "stopped" },
};

export const READY: Record<AgentRow["readiness"], string> = { product: "Runs in your own organizations", example: "Runs an example only", none: "Nothing built to run" };
export const HANDLER: Record<SkillRow["handler"], string> = { product: "Built. Never runs in a test workspace", example: "Example code", none: "Not built" };
export const TESTS: Record<SkillRow["tests"], Badge> = {
  passing: { label: "Contract checks pass", tone: "good", icon: "done" },
  failing: { label: "Contract checks fail", tone: "critical", icon: "failed" },
  notBuilt: { label: "Shape checked only", tone: "neutral", icon: "soon" },
};
export const APPROVAL: Record<SkillRow["approval"], string> = { none: "None", beforeUse: "A person approves the result before it is used", beforeRun: "A person approves the exact request first" };

/** The same, short enough to sit beside a skill in a list. */
export const APPROVAL_SHORT: Record<SkillRow["approval"], string | null> = { none: null, beforeUse: "A person approves each result", beforeRun: "A person approves each request" };

const REASON: Record<string, string> = {
  agent_archived: "The agent was archived",
  agent_deprecated: "The agent is no longer used",
  agent_not_active: "The agent is not active",
  skill_archived: "This version of the skill was archived",
  skill_deprecated: "This version of the skill is no longer used",
  skill_not_active: "This version of the skill is not active",
  work_out_of_date: "Asked for before the agent or skill was changed",
  grant_disabled: "The agent's use of this skill was ended",
  grant_missing: "The agent is not allowed this skill",
  not_bound: "The agent is not allowed this skill",
  flag_off: "Engineering OS was switched off",
  no_open_grant: "The person's access had ended",
  grant_replaced: "The person's access was replaced",
  agents_paused: "Agents are paused here",
  platform_halted: "Vistrial has stopped all agents",
  invalid_result: "The result did not have the right shape",
  agent_available: "The agent was made available, not active",
  skill_available: "The skill was made available, not active",
  agent_active: "The agent was changed",
  agent_experimental: "The agent was changed",
  skill_active: "The skill was changed",
  skill_experimental: "The skill was changed",
};
/** A reason code in words. One nobody has written words for is still shown as a stop, never as a code. */
export const reasonWords = (code: string) => REASON[code] ?? "A check stopped it";

export const FILING: Record<Work["filing"], string | null> = {
  none: null,
  unsent: "Not filed yet",
  submitted: "Handed over, no answer yet",
  confirmed: "Filed",
  unknown: "Handed over, and nobody knows if it arrived. Check by hand",
  cancelled: "Not filed",
};

export const day = (at: number) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
export const moment = (at: number) => new Date(at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
export const list = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
