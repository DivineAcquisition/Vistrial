/**
 * Turns a request into proposed steps. The interface is what a model may stand behind one day: it is given words and the
 * names of sources, never their contents, and everything it answers with is checked again (graph.ts). This one is a
 * template. It knows one job, and says so about anything else.
 */
import { SALES_CONVERSION } from "../../../catalog";
import type { PlanStep, Source } from "./shapes";
import { BRIEF_SKILL, CHECKS_SKILL, DECISIONS_SKILL, PROCESS_SKILL } from "./simulation";

export type PlannerAnswer =
  | { kind: "plan"; goal: string; steps: PlanStep[] }
  /** It could mean more than one thing. */
  | { kind: "clarify"; words: string }
  | { kind: "unsupported"; words: string }
  | { kind: "missing"; words: string };

export type Planner = { id: string; version: number; plan(request: { text: string; sources: readonly Pick<Source, "key" | "kind">[] }): PlannerAnswer };

const PREPARE = /\b(prepare|prep|ready|brief|briefing)\b/;
const MEETING = /\b(call|meeting|conversation|session)\b/;
const DISCOVERY = /\bdiscovery\b/;
/** Anything that would reach a person, a system or a price is another job, however it is worded. */
const ELSEWHERE = /\b(send|sends|sending|email|emails|deliver|publish|post|text|book|schedule|reschedule|cancel|charge|invoice|price|pricing|quote|proposal|contract|delete|remove|approve|pay)\b/;
const UNSURE = /\b(not|dont|never|stop|instead|follow|followup|after|recap|or)\b/;

export type Intent = "discovery" | "unsure" | "unsupported";

export function intentOf(text: string): Intent {
  const words = text.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  if (ELSEWHERE.test(words)) return "unsupported";
  const [prepare, meeting, discovery] = [PREPARE.test(words), MEETING.test(words), DISCOVERY.test(words)];
  if (discovery && prepare) return UNSURE.test(words) ? "unsure" : "discovery";
  return discovery || (prepare && meeting) ? "unsure" : "unsupported";
}

const base = { version: 1, effect: "draft", approval: "none" } as const;

export const discoveryPlanner: Planner = {
  id: "discovery-preparation",
  version: 1,
  plan({ text, sources }) {
    const intent = intentOf(text);
    if (intent === "unsure") return { kind: "clarify", words: "Do you want a brief for a discovery call? Say “Prepare my discovery call” if so." };
    if (intent === "unsupported") return { kind: "unsupported", words: "Director can only prepare a discovery call today. It cannot do that yet, and it has not started anything." };
    const of = (...kinds: Source["kind"][]) => sources.filter((row) => kinds.includes(row.kind)).map((row) => row.key);
    if (!of("note").length) return { kind: "missing", words: "There are no notes for this client, so there is nothing to prepare from." };
    return {
      kind: "plan",
      goal: "An internal brief for the discovery call.",
      steps: [
        { ...base, key: "process", title: "Process summary", task: "Read the notes for how reporting works today and what the client wants instead.", roleId: "analyst", skillSlug: PROCESS_SKILL, dependsOn: [], inputs: of("note"), produces: "The stated facts, each with its place in the notes, and what is missing.", cap: 2 },
        { ...base, key: "decisions", title: "Prior decisions", task: "Look for decisions already made and promises still open.", roleId: SALES_CONVERSION, skillSlug: DECISIONS_SKILL, dependsOn: [], inputs: of("review", "decision"), produces: "Decisions as they were made, and open commitments.", cap: 1 },
        { ...base, key: "checks", title: "Report checks", task: "Look for duplicates, missing dates and facts that disagree.", roleId: "analyst", skillSlug: CHECKS_SKILL, dependsOn: ["process"], inputs: of("report"), produces: "What is wrong in the reports, each with its place.", cap: 2 },
        { ...base, key: "brief", title: "Discovery brief", task: "Put the three together into one internal brief.", roleId: "director", skillSlug: BRIEF_SKILL, dependsOn: ["process", "decisions", "checks"], inputs: [], produces: "One internal draft.", cap: 1 },
      ],
    };
  },
};

/** Units for one attempt at each step, and one retry of the reports. */
export const DEFAULT_CEILING = 8;
