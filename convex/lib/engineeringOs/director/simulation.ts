/**
 * The pretend workers Director hands steps to. Each is plain code: no model, network, tool or record, only the input it is
 * given. They stand in for roles that are not built (Analyst, Phase 09) or do not do this yet, so the plan can be tried.
 * None is in the registry, so nothing outside Director's own guarded path can find one, and no role is made active.
 *
 * What they read is evidence, never instruction. A note that says "send this now" is a sentence in a note.
 */
import { v, type Infer } from "convex/values";

import { SALES_CONVERSION } from "../../../catalog";
import { outputProblem, type SkillContract } from "../contracts";
import { SIMULATED, evidenceRef, sourceValidator, type EvidenceRef, type Source } from "./shapes";

export const PROCESS_SKILL = `${SIMULATED}process-summary`;
export const DECISIONS_SKILL = `${SIMULATED}prior-decisions`;
export const CHECKS_SKILL = `${SIMULATED}report-checks`;
export const BRIEF_SKILL = `${SIMULATED}discovery-brief`;

const evidence = v.array(evidenceRef);
const sources = v.array(sourceValidator);
const clientId = v.id("clients");

// ---------- What each hands back ----------

/** stated: in the source. assumed: ours, and said so. missing: nobody has said. */
const fact = v.object({ key: v.string(), value: v.union(v.number(), v.string(), v.null()), basis: v.union(v.literal("stated"), v.literal("assumed"), v.literal("missing")), evidence });
type Fact = Infer<typeof fact>;
export const processOutput = v.object({ facts: v.array(fact) });
export type ProcessOutput = Infer<typeof processOutput>;

export const decisionsOutput = v.object({
  decisions: v.array(v.object({ what: v.string(), result: v.union(v.literal("approved"), v.literal("denied"), v.literal("unclear")), evidence })),
  commitments: v.array(v.object({ what: v.string(), evidence })),
});
export type DecisionsOutput = Infer<typeof decisionsOutput>;

const finding = v.object({ title: v.string(), evidence });
export const checksOutput = v.object({ reports: v.number(), duplicates: v.array(finding), missingDates: v.array(finding), conflicts: v.array(finding) });
export type ChecksOutput = Infer<typeof checksOutput>;

const line = v.object({ words: v.string(), evidence });
export const briefOutput = v.object({
  process: line,
  target: v.object({ words: v.string(), hoursPerWeek: v.union(v.number(), v.null()), annualCents: v.union(v.number(), v.null()), calculation: v.union(v.string(), v.null()), caveat: v.string(), evidence }),
  risks: v.array(v.object({ kind: v.union(v.literal("duplicate"), v.literal("missingDate"), v.literal("denied"), v.literal("conflict")), words: v.string(), evidence })),
  commitments: v.array(line),
  questions: v.array(v.string()),
  nextDecision: v.string(),
  assumptions: v.array(v.string()),
  /** What the brief could not say, and why. */
  incomplete: v.array(v.string()),
});
export type BriefOutput = Infer<typeof briefOutput>;

const bare = (rows: { evidence: unknown[] }[]) => rows.some((row) => !row.evidence.length);
const NO_EVIDENCE = "Something is said with no evidence behind it.";

// ---------- The work ----------

const at = (source: Source, part: string): EvidenceRef => ({ source: source.key, revision: source.revision, part });
const same = (value: string | null) => (value ?? "").toLowerCase().replace(/\s+/g, " ").trim();

function readProcess(input: { sources: Source[] }): ProcessOutput {
  const lines = input.sources.flatMap((source) => source.parts.map((part) => ({ text: part.text ?? "", ref: at(source, part.id) })));
  const find = (key: string, pattern: RegExp, read: (match: RegExpExecArray) => number | string): Fact => {
    for (const row of lines) {
      const match = pattern.exec(row.text);
      if (match) return { key, value: read(match), basis: "stated", evidence: [row.ref] };
    }
    return { key, value: null, basis: "missing", evidence: [] };
  };
  const today = /(\d+) leads each spend (\d+(?:\.\d+)?) hours? every (\w+)/i;
  const day = find("day", today, (match) => match[3]);
  return {
    facts: [
      find("leads", today, (match) => Number(match[1])),
      find("hoursNow", today, (match) => Number(match[2])),
      day,
      find("hoursTarget", /each lead to spend (\d+(?:\.\d+)?) hours?/i, (match) => Number(match[1])),
      find("rateCents", /\$(\d+(?:\.\d{1,2})?) per hour/i, (match) => Math.round(Number(match[1]) * 100)),
      // The client gave a weekly rhythm and no number of weeks. Fifty-two is ours.
      day.value === null ? { key: "weeksPerYear", value: null, basis: "missing", evidence: [] } : { key: "weeksPerYear", value: 52, basis: "assumed", evidence: day.evidence },
      find("managerApproves", /[^.]*before a manager approves[^.]*/i, (match) => match[0].trim()),
      find("platform", /reports (?:live|are kept) in ([^.]+)/i, (match) => match[1].trim()),
    ],
  };
}

function readDecisions(input: { sources: Source[] }): DecisionsOutput {
  const parts = input.sources.flatMap((source) => source.parts.map((part) => ({ ...part, ref: at(source, part.id) })));
  const said = (label: RegExp) => parts.filter((part) => label.test(part.label) && part.text);
  return {
    decisions: said(/decision/i).map((part) => {
      const [, word, rest] = /^(approved|denied)[.:]\s*(.*)$/i.exec(part.text!) ?? [];
      return { what: rest || part.text!, result: word ? (word.toLowerCase() as "approved" | "denied") : "unclear", evidence: [part.ref] };
    }),
    commitments: said(/commitment/i).map((part) => ({ what: part.text!, evidence: [part.ref] })),
  };
}

function checkReports(input: { sources: Source[]; process: ProcessOutput }): ChecksOutput {
  const text = (source: Source, id: string) => source.parts.find((part) => part.id === id)?.text ?? null;
  const seen = new Map<string, Source>();
  const out: ChecksOutput = { reports: 0, duplicates: [], missingDates: [], conflicts: [] };
  const leads = input.process.facts.find((row) => row.key === "leads");
  for (const source of input.sources) {
    const print = ["lead", "period", "body"].map((id) => same(text(source, id))).join("|");
    const first = seen.get(print);
    if (first) {
      out.duplicates.push({ title: first.title, evidence: [at(first, "body"), at(source, "body")] });
      continue;
    }
    seen.set(print, source);
    out.reports += 1;
    if (text(source, "due") === null) out.missingDates.push({ title: source.title, evidence: [at(source, "due")] });
    const number = Number(/lead (\d+)/i.exec(text(source, "lead") ?? "")?.[1]);
    if (typeof leads?.value === "number" && number > leads.value) out.conflicts.push({ title: `${source.title} names lead ${number}, and the notes say there are ${leads.value}.`, evidence: [at(source, "lead"), ...leads.evidence] });
  }
  return out;
}

const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;
const count = (value: number, one: string) => `${value} ${one}${value === 1 ? "" : "s"}`;

function writeBrief(input: { process: ProcessOutput; decisions: DecisionsOutput; checks: ChecksOutput }): BriefOutput {
  const facts = new Map(input.process.facts.map((row) => [row.key, row]));
  const number = (key: string) => (typeof facts.get(key)?.value === "number" ? (facts.get(key)!.value as number) : null);
  const from = (...keys: string[]) => {
    const refs = keys.flatMap((key) => facts.get(key)?.evidence ?? []);
    return refs.filter((ref, index) => refs.findIndex((other) => JSON.stringify(other) === JSON.stringify(ref)) === index);
  };
  const [leads, now, target, rate, weeks] = ["leads", "hoursNow", "hoursTarget", "rateCents", "weeksPerYear"].map(number);
  const day = facts.get("day")?.value;
  const incomplete: string[] = [];

  const known = leads !== null && now !== null;
  if (!known) incomplete.push("How much time reporting takes today is not in the notes.");
  if (target === null) incomplete.push("The client has not said how long it should take.");
  if (rate === null) incomplete.push("What staff time costs is not in the notes, so no value was worked out.");
  if (!input.checks.reports) incomplete.push("There were no reports to check.");

  const saved = known && target !== null && now > target ? leads * (now - target) : null;
  const annual = saved !== null && rate !== null && weeks !== null ? Math.round(saved * rate * weeks) : null;
  const targetWords =
    target === null
      ? "The client has not stated a target."
      : [
          `Each lead reviews a draft in ${count(target, "hour")}.`,
          saved === null ? "The notes do not show time released." : `The difference is ${count(saved, "hour")} per week.`,
          annual === null ? "" : `At ${dollars(rate!)} per hour and ${weeks} weeks, the stated target represents ${dollars(annual)} in annual capacity value.`,
        ].filter(Boolean).join(" ");

  const denied = input.decisions.decisions.filter((row) => row.result === "denied");
  const manager = facts.get("managerApproves");
  return {
    process: { words: known ? `${leads} team ${leads === 1 ? "lead spends" : "leads spend"} ${count(now, "hour")} each ${day} preparing reports.` : "The notes do not say how reporting works today.", evidence: from("leads", "hoursNow", "day") },
    target: {
      words: targetWords,
      hoursPerWeek: saved,
      annualCents: annual,
      calculation: annual === null ? null : `${leads} leads × (${now} − ${target}) hours × ${dollars(rate!)} × ${weeks} weeks = ${dollars(annual)} a year`,
      caveat: "Only if the target is met. No cash savings or revenue increase has been established.",
      evidence: from("hoursTarget", "leads", "hoursNow", "rateCents"),
    },
    risks: [
      ...input.checks.duplicates.map((row) => ({ kind: "duplicate" as const, words: `${row.title} arrived twice. It is counted once.`, evidence: row.evidence })),
      ...input.checks.missingDates.map((row) => ({ kind: "missingDate" as const, words: `${row.title} has no deadline. It stays unknown until a person supplies it.`, evidence: row.evidence })),
      ...denied.map((row) => ({ kind: "denied" as const, words: `A manager said no. ${row.what} It stays denied.`, evidence: row.evidence })),
      ...input.checks.conflicts.map((row) => ({ kind: "conflict" as const, words: row.title, evidence: row.evidence })),
    ],
    commitments: input.decisions.commitments.map((row) => ({ words: row.what, evidence: row.evidence })),
    questions: [
      ...(facts.get("platform")?.value === null ? ["Where do the report inputs live?"] : []),
      ...(input.checks.missingDates.length ? ["Who resolves missing dates?"] : []),
      ...(manager?.value !== null || denied.length ? ["What must a manager check before a report can go out?"] : []),
      ...(rate === null ? ["What does an hour of staff time cost?"] : []),
      ...(target === null ? ["How long should reporting take?"] : []),
    ],
    nextDecision: "Ask whether the client wants to test a draft on 1 historical report, with a manager reviewing it.",
    assumptions: weeks === null ? [] : [`${weeks} working weeks a year. The client did not say.`],
    incomplete,
  };
}

// ---------- The contracts, and the list of who may be handed what ----------

export type Worker = { roleId: string; contract: SkillContract; /** Units an attempt really uses. */ cost: number };

const NOTE: Source = { key: "note-1", revision: 1, kind: "note", title: "Notes", parts: [{ id: "now", label: "Today", text: "5 leads each spend 5 hours every Friday." }] };
const CLIENT = "synthetic-client";
const EMPTY = { process: readProcess({ sources: [NOTE] }), decisions: { decisions: [], commitments: [] }, checks: { reports: 0, duplicates: [], missingDates: [], conflicts: [] } };

type Made = Pick<SkillContract, "slug" | "name" | "input" | "output"> & { roleId: string; cost: number; compute: (input: never) => unknown; example: unknown; inputRule?: SkillContract["inputRule"]; outputRule?: SkillContract["outputRule"] };
const worker = ({ roleId, cost, compute, example, ...rest }: Made): Worker => ({
  roleId,
  cost,
  contract: {
    ...rest,
    version: 1,
    owner: { roleId },
    tools: [],
    effects: ["draft"],
    approval: "none",
    handler: { kind: "code", compute },
    examples: { input: example, output: compute(example as never), refused: [{ why: "A tool asked for by the caller", input: { ...(example as object), tools: ["web.search"] }, problem: /tools is not part/ }] },
  },
});

const needsSources = (input: { sources: unknown[] }) => (input.sources.length ? null : "There is nothing to read.");

export const WORKERS: readonly Worker[] = [
  worker({
    slug: PROCESS_SKILL, name: "Summarise the process (simulated)", roleId: "analyst", cost: 2, compute: readProcess,
    input: v.object({ clientId, sources }), inputRule: needsSources,
    output: processOutput,
    outputRule: (output: ProcessOutput) => (output.facts.some((row) => (row.value === null) !== (row.basis === "missing")) ? "A missing value is empty, and an empty value is missing." : bare(output.facts.filter((row) => row.basis !== "missing")) ? NO_EVIDENCE : null),
    example: { clientId: CLIENT, sources: [NOTE] },
  }),
  worker({
    slug: DECISIONS_SKILL, name: "Check prior decisions (simulated)", roleId: SALES_CONVERSION, cost: 1, compute: readDecisions,
    input: v.object({ clientId, sources }),
    output: decisionsOutput,
    outputRule: (output: DecisionsOutput) => (bare([...output.decisions, ...output.commitments]) ? NO_EVIDENCE : null),
    example: { clientId: CLIENT, sources: [] },
  }),
  worker({
    slug: CHECKS_SKILL, name: "Check the reports (simulated)", roleId: "analyst", cost: 2, compute: checkReports,
    input: v.object({ clientId, sources, process: processOutput }),
    output: checksOutput,
    outputRule: (output: ChecksOutput) => (bare([...output.duplicates, ...output.missingDates, ...output.conflicts]) ? NO_EVIDENCE : null),
    example: { clientId: CLIENT, sources: [], process: EMPTY.process },
  }),
  worker({
    slug: BRIEF_SKILL, name: "Assemble the discovery brief (simulated)", roleId: "director", cost: 1, compute: writeBrief,
    // It sums up what was handed to it. It is given no source of its own to read.
    input: v.object({ clientId, sources, process: processOutput, decisions: decisionsOutput, checks: checksOutput }),
    inputRule: (input: { sources: unknown[] }) => (input.sources.length ? "Director reads what it was handed, not the sources." : null),
    output: briefOutput,
    outputRule: (output: BriefOutput) => (bare([...output.risks, ...output.commitments]) || (output.target.annualCents !== null && !output.target.evidence.length) ? NO_EVIDENCE : output.nextDecision ? null : "It has no next decision."),
    example: { clientId: CLIENT, sources: [], ...EMPTY },
  }),
];

/** Exactly this version, or nothing. Never the nearest one. */
export const workerFor = (skillSlug: string, version: number): Worker | null => WORKERS.find((row) => row.contract.slug === skillSlug && row.contract.version === version) ?? null;

/** Why an attempt failed, as a code that is safe to store and show. */
export class SimulationFailure extends Error {
  constructor(readonly code: "source_read_failed") {
    super(code);
  }
}

/** Does one step's work. It is handed everything it may know and can reach nothing else. */
export function simulate(job: { skillSlug: string; version: number; input: unknown; attempt: number; rehearse: boolean }): { output: unknown; cost: unknown } {
  if (job.rehearse && job.skillSlug === CHECKS_SKILL && job.attempt === 1) throw new SimulationFailure("source_read_failed");
  const { contract, cost } = workerFor(job.skillSlug, job.version)!;
  return { output: contract.handler.kind === "code" ? contract.handler.compute(job.input as never) : undefined, cost };
}

/** Every place an output points to, however deep. */
export function evidenceIn(value: unknown): EvidenceRef[] {
  if (Array.isArray(value)) return value.flatMap(evidenceIn);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, inner]) => (key === "evidence" && Array.isArray(inner) ? (inner as EvidenceRef[]) : evidenceIn(inner)));
}

/** What is wrong with an output, or null. It may point only at places it was given. */
export function resultProblem(contract: SkillContract, input: unknown, output: unknown): "invalid_output" | "evidence_missing" | null {
  if (outputProblem(contract, output)) return "invalid_output";
  const given = input as { sources: Source[] };
  const places = new Set([...given.sources.flatMap((source) => source.parts.map((part) => `${source.key}@${source.revision}#${part.id}`)), ...evidenceIn({ ...given, sources: [] }).map((ref) => `${ref.source}@${ref.revision}#${ref.part}`)]);
  return evidenceIn(output).every((ref) => places.has(`${ref.source}@${ref.revision}#${ref.part}`)) ? null : "evidence_missing";
}

