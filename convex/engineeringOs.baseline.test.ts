/**
 * @vitest-environment edge-runtime
 *
 * Engineering OS, Phase 01: what the product does today, held still so later phases can prove parity.
 * These are characterization tests. They describe current behaviour, including behaviour the plan calls a gap
 * (named "Gap" below and explained in docs/engineering-os/inventory.md). When a later phase closes a gap on
 * purpose, it changes that test and says so in docs/engineering-os/progress.md; any other failure is a regression.
 *
 * Everything runs in convex-test with a scripted model. No deployment, provider or customer record is touched.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { CATALOG } from "./catalog";
import { approvedReportsFor } from "./lib/approvedReports";
import { ROUTE_CHOICES, ROUTE_QUESTION, routeIntent } from "./lib/chatRouting";
import { GUARDED } from "./lib/clientGuard";
import { NOT_FOUND } from "./lib/errors";
import { answerFor } from "./lib/facts";
import { skillFor } from "./lib/skills";
import type { ScriptedModel } from "./lib/toolRouter";
import schema from "./schema";
import type { SkillModule } from "./skills/types";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const makeTester = () => convexTest(schema, modules);
type Tester = ReturnType<typeof makeTester>;
type Caller = ReturnType<Tester["withIdentity"]>;

const NOW = Date.UTC(2026, 10, 14, 15);
const DAY = 86_400_000;
const STRATEGIST = "growth-architect";
const DEALMAKER = "sales-conversion";
const SECRET = "page-secret";

function person(subject: string) {
  return { subject, email: `${subject}@example.com`, name: subject, issuer: "https://clerk.vistrial.test", tokenIdentifier: `https://clerk.vistrial.test|${subject}` };
}

async function message(work: Promise<unknown>) {
  try {
    await work;
  } catch (error) {
    const data = (error as { data?: { message?: unknown } }).data;
    return typeof data?.message === "string" ? data.message : String(error);
  }
  throw new Error("expected a refusal");
}

function scriptModel(answer: (input: string) => unknown) {
  const inputs: string[] = [];
  (globalThis as { __vistrialScriptedModel?: ScriptedModel }).__vistrialScriptedModel = (params) => {
    const input = String(params.messages[0].content);
    inputs.push(input);
    return { text: JSON.stringify(answer(input)) };
  };
  return inputs;
}

/** An organization with one agent on, scripted model routes, and an Admin and a Member who joined by invite. */
async function organization(t: Tester, agentSlug: string) {
  const owner = t.withIdentity(person("dana"));
  const workspaceId = await owner.mutation(api.workspace.create, { name: "Northpeak" });
  const join = async (subject: string, role: "admin" | "member") => {
    const invite = await owner.mutation(api.workspace.invite, { workspaceId, email: `${subject}@example.com`, role });
    const joined = t.withIdentity(person(subject));
    await joined.mutation(api.workspace.acceptInvite, { token: invite.token });
    return joined;
  };
  const admin = await join("ada", "admin");
  const member = await join("milo", "member");
  await owner.mutation(api.workspace.setAgentState, { workspaceId, slug: agentSlug, state: "on" });
  await t.run(async (ctx) => {
    for (const workKind of ["classify", "research", "write", "summarize"]) {
      const row = await ctx.db.query("modelRoutes").withIndex("by_workKind", (q) => q.eq("workKind", workKind)).unique();
      if (!row) await ctx.db.insert("modelRoutes", { workKind, provider: "fake", model: "fake-scripted", fallbackProvider: "fake", fallbackModel: "fake-scripted" });
    }
  });
  return { owner, admin, member, workspaceId };
}

async function finish(t: Tester, caller: Caller, workspaceId: Id<"workspaces">, runId: Id<"agentRuns">) {
  let status = "queued";
  for (let i = 0; i < 40 && (status === "queued" || status === "running"); i += 1) {
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
    status = (await caller.query(api.runs.get, { workspaceId, runId })).status as string;
  }
  return status;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("PUBLIC_FORM_SECRET", SECRET);
  vi.stubEnv("SITE_URL", "https://app.example.com");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete (globalThis as { __vistrialScriptedModel?: ScriptedModel }).__vistrialScriptedModel;
});

// ---------- The registry a later phase must keep ----------

/** slug, owner agent, tools, asset kind. Changing any of these breaks stored runs, assets or caps. */
const PRODUCT_SKILLS: [slug: string, agent: string, tools: string[], asset: string | null][] = [
  ["conversation-intelligence", DEALMAKER, ["cr.read", "cr.check", "cr.save"], "callReview"],
  ["creative-production", STRATEGIST, ["cp.context", "cp.check", "cp.save"], "adCopySet"],
  ["deal-briefing", DEALMAKER, ["dbr.read", "dbr.check", "dbr.save", "web.fetch"], "preCallBrief"],
  ["follow-up-engine", DEALMAKER, ["fu.scan", "fu.check", "fu.save"], null],
  ["growth-diagnostics", STRATEGIST, ["gd.read", "gd.check", "gd.save"], "growthDiagnosis"],
  ["industry-trends", STRATEGIST, ["it.read", "web.search", "it.save"], null],
  ["landing-page-build", STRATEGIST, ["lpb.context", "lpb.check", "lpb.save"], "landingPage"],
  ["landing-page-teardown", STRATEGIST, ["lp.context", "web.search", "page.read", "lp.apply", "lp.check", "lp.save"], "pageTeardown"],
  ["objection-playbook", DEALMAKER, ["obp.read", "obp.check", "obp.save"], "objectionPlaybook"],
  ["offer-intelligence", STRATEGIST, ["oi.context", "oi.check", "oi.save"], "offerAnalysis"],
  ["pipeline-forensics", DEALMAKER, ["pf.read", "pf.check", "pf.save"], "pipelineReview"],
  ["playbook-study", DEALMAKER, ["pbs.read", "pbs.gather", "pbs.check", "pbs.save"], null],
  ["proposal-architect", DEALMAKER, ["pa.read", "pa.check", "pa.save"], "proposal"],
  ["task-proposer", STRATEGIST, ["tp.read", "tp.save"], null],
];

/** Every skill module on disk, each resolved through the registry the runtime uses. */
async function skillModules() {
  const found: SkillModule[] = [];
  for (const load of Object.values(import.meta.glob(["./skills/*.ts", "./skills/*/index.ts", "!./**/*.test.ts"]))) {
    for (const value of Object.values((await load()) as Record<string, unknown>)) {
      const skill = value as SkillModule | null;
      if (skill && typeof skill === "object" && "slug" in skill && "agentSlug" in skill && "tools" in skill) found.push(skill);
    }
  }
  for (const skill of found) expect(skillFor(skill.slug, true), `${skill.slug} is registered`).toBe(skill);
  return found;
}

describe("the agent and skill registry", () => {
  it("has seven agents with these ids, two of them live", () => {
    expect(CATALOG.map((agent) => [agent.slug, agent.status])).toEqual([
      ["growth-architect", "live"],
      ["campaign-execution", "planned"],
      ["sales-conversion", "live"],
      ["activation", "planned"],
      ["retention", "planned"],
      ["expansion", "planned"],
      ["operations-intelligence", "planned"],
    ]);
  });

  it("has fifteen product skill modules with these ids, owners, tools and outputs, and three development ones", async () => {
    const skills = await skillModules();
    const product = skills.filter((skill) => !skill.devOnly);
    expect(product).toHaveLength(15);
    for (const [slug, agent, tools, asset] of PRODUCT_SKILLS) {
      const skill = product.find((row) => row.slug === slug);
      expect([slug, skill?.agentSlug, skill?.tools, skill?.output?.assetKind ?? null]).toEqual([slug, agent, tools, asset]);
    }
    // Market Intelligence's tool list is long and changes with its sources, so only its identity is held here.
    const listed = new Set(PRODUCT_SKILLS.map(([slug]) => slug));
    expect(product.filter((row) => !listed.has(row.slug)).map((row) => [row.slug, row.agentSlug, row.output?.assetKind])).toEqual([["market-intelligence", STRATEGIST, "marketReport"]]);
    const development = skills.filter((skill) => skill.devOnly).map((skill) => skill.slug).sort();
    expect(development).toEqual(["test-echo", "test-research", "test-sources"]);
    // Off unless the deployment turns development skills on.
    for (const slug of development) expect(skillFor(slug, false)).toBeNull();
  });

  it("Gap: two catalog skills have no module, and four modules are in no catalog", async () => {
    const skills = await skillModules();
    const catalogSkills = CATALOG.flatMap((agent) => agent.skills);
    const built = new Set(skills.map((skill) => skill.slug));
    expect(catalogSkills.filter((skill) => !built.has(skill.slug)).map((skill) => [skill.slug, skill.status])).toEqual([
      ["campaign-strategy", "comingSoon"],
      ["funnel-architect", "comingSoon"],
    ]);
    const listed = new Set(catalogSkills.map((skill) => skill.slug));
    expect(skills.filter((skill) => !skill.devOnly && !listed.has(skill.slug)).map((skill) => skill.slug).sort()).toEqual(["industry-trends", "landing-page-build", "playbook-study", "task-proposer"]);
  });

  it("syncs the catalog without changing ids, but deletes a skill row and retires an agent the catalog does not name", async () => {
    const t = makeTester();
    await t.mutation(internal.seed.agents, {});
    const ids = () => t.run(async (ctx) => ({ agents: (await ctx.db.query("agents").collect()).map((row) => row._id), skills: (await ctx.db.query("skills").collect()).map((row) => row._id) }));
    const before = await ids();
    await t.mutation(internal.seed.agents, {});
    expect(await ids()).toEqual(before);

    const strays = await t.run(async (ctx) => {
      const skill = (await ctx.db.query("skills").collect())[0];
      const agent = (await ctx.db.query("agents").collect())[0];
      const copy = <T extends { _id: unknown; _creationTime: number }>(row: T) => {
        const { _id, _creationTime, ...rest } = row;
        void _id;
        void _creationTime;
        return rest;
      };
      return {
        skill: await ctx.db.insert("skills", { ...copy(skill), slug: "not-in-catalog", sort: 99 }),
        agent: await ctx.db.insert("agents", { ...copy(agent), slug: "not-in-catalog", sort: 99 }),
      };
    });
    await t.mutation(internal.seed.agents, {});
    // A role registry must live in the code catalog or in its own table: a row added by hand here does not last.
    expect(await t.run((ctx) => ctx.db.get(strays.skill))).toBeNull();
    expect((await t.run((ctx) => ctx.db.get(strays.agent)))?.retired).toBe(true);
  });
});

describe("the public door that starts a run", () => {
  it("refuses work no screen offers, to a Member and to the Owner", async () => {
    const t = makeTester();
    const { owner, member, workspaceId } = await organization(t, STRATEGIST);
    for (const who of [member, owner]) {
      for (const skillSlug of ["industry-trends", "task-proposer", "landing-page-build", "playbook-study"]) {
        expect(await message(who.mutation(api.runs.start, { workspaceId, agentSlug: STRATEGIST, skillSlug })), skillSlug).toBe(NOT_FOUND);
      }
    }
    expect(await t.run((ctx) => ctx.db.query("agentRuns").collect())).toEqual([]);
  });

  it("refuses the organization's own work to a Member who was switched off from it", async () => {
    const t = makeTester();
    const { owner, member, workspaceId } = await organization(t, STRATEGIST);
    const milo = (await owner.query(api.settings.people, { workspaceId })).members.find((row) => row.name === "milo")!;
    await owner.mutation(api.clients.setOwnWork, { workspaceId, memberId: milo.id, ownWork: false });
    expect((await member.query(api.clients.list, { workspaceId })).ownWork).toBe(false);
    expect(await message(member.mutation(api.runs.start, { workspaceId, agentSlug: STRATEGIST, skillSlug: "offer-intelligence" }))).toBe(NOT_FOUND);
    expect(await t.run((ctx) => ctx.db.query("agentRuns").collect())).toEqual([]);
    // Switched back on, the same call starts it.
    await owner.mutation(api.clients.setOwnWork, { workspaceId, memberId: milo.id, ownWork: true });
    expect(await member.mutation(api.runs.start, { workspaceId, agentSlug: STRATEGIST, skillSlug: "offer-intelligence" })).toBeTruthy();
  });

  it("refuses an agent that does not own the skill, and an agent that is off", async () => {
    const t = makeTester();
    const { owner, workspaceId } = await organization(t, STRATEGIST);
    await expect(owner.mutation(api.runs.start, { workspaceId, agentSlug: STRATEGIST, skillSlug: "follow-up-engine" })).rejects.toThrow();
    expect(await message(owner.mutation(api.runs.start, { workspaceId, agentSlug: DEALMAKER, skillSlug: "follow-up-engine" }))).toMatch(/^Turn on the /);
    expect(await t.run((ctx) => ctx.db.query("agentRuns").collect())).toEqual([]);
  });
});

// ---------- A channel strategy request ----------

const CHANNEL_REQUESTS = [
  "Which channel should I focus on: LinkedIn, email, Meta or YouTube?",
  "Build me a channel strategy",
  "Create a 90-day marketing channel plan",
  "Where should I put my ad budget?",
];

/** An offer analysis whose every change names a channel, answered from the sources the input shows. */
function offerAnswer(input: string) {
  const ids = (platform: string) => [...input.matchAll(new RegExp(`"id":"([^"]+)","platform":"${platform}"`, "g"))].map((m) => m[1]);
  const [ads, pages] = [ids("metaAdLibrary"), ids("web")];
  const facts = [...input.matchAll(/^- \[([^\]]+)\] \w+: /gm)].map((m) => m[1]);
  const reports = [...input.matchAll(/"id":"([^"]+)","title":"[^"]*","version"/g)].map((m) => m[1]);
  const version = input.match(/\(version id ([^\s)]+)\):/)?.[1] ?? null;
  const change = (title: string, channel: string, newChannel: boolean, principle: string, metric: string, sourceRefIds: string[]) => ({
    title,
    evidence: { text: "Competitors lead with a free audit.", basis: "observed", sourceRefIds },
    fit: { text: "Fits the offer on record.", profileFields: version ? ["offer"] : [], factIds: facts.slice(0, 1), decisionIds: [] },
    channel,
    newChannel,
    principleIds: [principle],
    proposedChange: `${title} proposed`,
    validationMethod: "Compare four weeks before and after.",
    metric,
  });
  return {
    summary: "Competitors lead with a free audit; this offer does not.",
    offerPosition: { text: "Lead with a guaranteed result.", principleIds: ["value-equation", "commodity-escape"] },
    currentOffer: { product: "Operations advisory", price: "Not stated", guarantee: "Not stated", terms: "Not stated", basis: "stated", sourceRefIds: [], factIds: facts.slice(0, 1) },
    competitorOffers: [
      { competitor: "Alder", offer: "Free audit", price: "Not stated", guarantee: "Not stated", basis: "observed", sourceRefIds: pages.slice(0, 1) },
      { competitor: "Birch", offer: "Fixed-fee review", price: "Not stated", guarantee: "Not stated", basis: "observed", sourceRefIds: pages.slice(1, 2) },
    ],
    gapsAndRisks: [{ kind: "gap", statement: "No guarantee is stated.", basis: "inferred", sourceRefIds: pages.slice(0, 1) }],
    changes: [
      change("Guarantee the audit", "paidSocial", false, "guarantee", "costPerLead", ads.slice(0, 1)),
      change("Small paid audit first", "paidSocial", false, "self-liquidating-entry", "costPerBooking", ads.slice(0, 1)),
      change("Own one category", "search", true, "commodity-escape", "conversionRate", pages.slice(0, 2)),
    ],
    limits: ["The research covered public pages only."],
    contextUsed: { profileVersionId: version, factIds: facts.slice(0, 1), reportIds: reports },
  };
}

/** An approved market report on file, as Market Intelligence saves one: the prerequisite of an offer analysis. */
async function approvedResearch(t: Tester, workspaceId: Id<"workspaces">) {
  await t.run(async (ctx) => {
    const projectId = await ctx.db.insert("researchProjects", { workspaceId, title: "Market", objective: "What do competitors lead with?", market: "Operations advisory", geography: "US", competitors: [], platforms: ["web"], suppliedUrls: [], status: "ready", createdBy: "dana", createdAt: 1, updatedAt: 1 });
    const runId = await ctx.db.insert("agentRuns", { workspaceId, agentSlug: STRATEGIST, skillSlug: "market-intelligence", status: "completed", startedBy: "dana", inputRef: projectId, startedAt: 1, costCents: 0, inputTokens: 0, outputTokens: 0 });
    const sources: Id<"sourceRefs">[] = [];
    for (const [url, title, platform] of [
      ["https://alder.example.com/audit", "Alder: free audit", "web"],
      ["https://birch.example.com/review", "Birch: fixed-fee review", "web"],
      ["https://www.facebook.com/ads/library/?id=111", "Cedar ad: free audit", "metaAdLibrary"],
    ] as const) {
      sources.push(await ctx.db.insert("sourceRefs", { workspaceId, projectId, runId, origin: "found", platform, kind: platform === "web" ? "page" : "ad", url, canonicalUrl: url, title, observedAt: NOW - DAY, availability: "available", excerpt: title, classification: { offer: title.split(": ")[1], classifiedBy: "model", classifiedAt: 1 } }));
    }
    const assetId = await ctx.db.insert("assets", { workspaceId, kind: "marketReport", title: "Market report", status: "approved", currentVersion: 1, createdByRun: runId, createdAt: 1 });
    const assetVersionId = await ctx.db.insert("assetVersions", { workspaceId, assetId, version: 1, body: "# Market report", createdBy: "agent" });
    await ctx.db.insert("evidence", { workspaceId, assetVersionId, claimKey: "finding-1", statement: "Competitors lead with a free audit.", basis: "observed", sourceRefIds: sources });
  });
}

describe("a channel strategy request", () => {
  it("Gap: is asked about, as no skill does it yet; Campaign Strategy cannot be opened or run", async () => {
    const t = makeTester();
    const { owner, workspaceId } = await organization(t, STRATEGIST);
    const routes = CHANNEL_REQUESTS.map((text) => [text, routeIntent(text)]);
    expect(routes).toEqual([
      ["Which channel should I focus on: LinkedIn, email, Meta or YouTube?", null],
      ["Build me a channel strategy", null],
      ["Create a 90-day marketing channel plan", null],
      ["Where should I put my ad budget?", null],
    ]);
    expect(ROUTE_CHOICES.map((choice) => choice.skill)).toEqual(["market-intelligence", "offer-intelligence", "growth-diagnostics"]);
    expect(await message(owner.mutation(api.agentChat.send, { workspaceId, text: "Build me a channel strategy", skill: "campaign-strategy" }))).toBe("That work has no chat yet.");
    await expect(owner.mutation(api.runs.start, { workspaceId, agentSlug: STRATEGIST, skillSlug: "campaign-strategy" })).rejects.toThrow();
    expect(await t.run((ctx) => ctx.db.query("agentRuns").collect())).toEqual([]);
  });

  it("reaches a channel-tagged Offer analysis through the chat, a confirmed plan, the run and an Admin's approval", async () => {
    const t = makeTester();
    const { owner, admin, workspaceId } = await organization(t, STRATEGIST);
    await owner.mutation(api.profile.saveDraft, { workspaceId, offer: "Operations advisory", priceNotes: "", audience: "Agency owners", geography: "US", channels: "Meta", brandVoice: "Plain", competitors: [] });
    await owner.mutation(api.profile.confirm, { workspaceId });
    await approvedResearch(t, workspaceId);
    const inputs = scriptModel(offerAnswer);

    // The chat asks which of three things is wanted rather than guessing, and runs nothing.
    const sent = await owner.mutation(api.agentChat.send, { workspaceId, text: "Build me a channel strategy" });
    expect(sent.route).toBeNull();
    expect(JSON.stringify(await owner.query(api.agentChat.get, { workspaceId, intakeId: sent.intakeId }))).toContain(ROUTE_QUESTION);

    // The closest existing work is the offer analysis, picked by the person.
    const picked = await owner.mutation(api.agentChat.send, { workspaceId, intakeId: sent.intakeId, text: "Work on my offer" });
    expect(picked.route).toBe("offer-intelligence");
    for (let i = 0; i < 8; i += 1) {
      const { intake } = await owner.query(api.skillIntake.get, { workspaceId, intakeId: sent.intakeId });
      if (intake.status !== "chatting") break;
      await owner.mutation(api.agentChat.send, { workspaceId, intakeId: sent.intakeId, text: "Operations advisory for agencies, sold through Meta ads" });
    }
    const planned = await owner.query(api.skillIntake.get, { workspaceId, intakeId: sent.intakeId });
    expect(planned.intake.status).toBe("ready");
    expect(planned.messages.at(-1)?.kind).toBe("plan");
    expect(inputs).toEqual([]);

    const { runId } = await owner.mutation(api.skillIntake.start, { workspaceId, intakeId: sent.intakeId });
    expect(await finish(t, owner, workspaceId, runId!)).toBe("completed");
    const list = await owner.query(api.assets.list, { workspaceId, kind: "offerAnalysis", paginationOpts: { numItems: 5, cursor: null } });
    expect(list.page).toHaveLength(1);
    const asset = await owner.query(api.assets.get, { workspaceId, assetId: list.page[0].id });
    expect(asset.status).toBe("draft");
    expect(asset.body).toContain("**Channel:**");
    expect(asset.body).toContain("Search (Google, Maps, local listings)");
    // What a channel strategy would need, and this does not give.
    expect(asset.body).not.toMatch(/linkedin|primary channel|stop condition|budget split/i);

    const queue = await admin.query(api.approvals.waiting, { workspaceId });
    expect(queue.items.map((row) => [row.kind, row.href])).toEqual([["publish", `/app/assets/${asset.id}`]]);
    await admin.mutation(api.approvals.decide, { workspaceId, approvalId: queue.items[0].id, approve: true });
    expect((await owner.query(api.assets.get, { workspaceId, assetId: asset.id })).status).toBe("approved");
  });
});

// ---------- Call review, proposal, approval, the lead's page ----------

const CALL = [
  "Milo: Thanks for joining. What made you book the call?",
  "Jordan: We need the Friday reports to stop eating the week.",
  "Milo: What would that be worth to you?",
  "Jordan: Our budget is around $3,000 a month.",
  "Milo: I'll send the proposal by Friday.",
].join("\n");

const REVIEW = {
  outcome: "Jordan asked for a proposal.",
  nextStep: "Send the proposal by Friday.",
  fit: [
    { field: "need", finding: "Less time on Friday reports", quote: "We need the Friday reports to stop eating the week", sourceId: "t1" },
    { field: "budget", finding: "Around $3,000 a month", quote: "Our budget is around $3,000 a month.", sourceId: "t1" },
  ],
  objections: [],
  commitments: [{ owner: "us", what: "Send the proposal", due: "2026-11-20", quote: "I'll send the proposal by Friday.", sourceId: "t1" }],
  coverage: [],
  stage: { stageRef: "", why: "" },
  decision: { status: "", quote: "" },
  coaching: [],
  recap: { subject: "Thanks for the call, Jordan", body: "Thanks for your time today. You want the Friday reports to take less of the week. I will send the proposal by Friday." },
};

const PROPOSAL = {
  title: "Reporting Review for Jordan",
  intro: "Thanks for the call, Jordan. You told us the Friday reports take too much of the week.",
  needs: [{ need: "Less time on Friday reports", quoteId: "q1" }],
  packageId: "f1",
  deliverables: ["Process map", "weekly check-in"],
  priceId: "f2",
  guaranteeId: "",
  proofIds: [],
  nextSteps: ["Reply to this email with any questions"],
  closing: "We look forward to hearing what you think.",
};

/** Runs the real call review and the real proposal, with a scripted model and synthetic records only. */
async function proposalFromCall(t: Tester) {
  const org = await organization(t, DEALMAKER);
  const { owner, workspaceId } = org;
  const transcriptId = await t.run(async (ctx) => {
    for (const [kind, title, body] of [
      ["package", "Reporting Review", "Six weeks. Process map, weekly check-in."],
      ["price", "Reporting Review: $4,500", "One payment."],
    ] as const) {
      await ctx.db.insert("playbookItems", { workspaceId, folder: "offer", kind, title, body, source: { type: "person" }, basis: "firstParty", status: "active", createdBy: "dana", createdAt: 1, updatedAt: 1 });
    }
    return ctx.db.insert("callTranscripts", { workspaceId, title: "Discovery call", tool: "Fathom", callDate: "2026-11-13", text: CALL, words: 50, addedBy: "dana", createdAt: NOW - DAY, consentConfirmedAt: NOW - DAY, agents: [DEALMAKER] });
  });
  const inputs = scriptModel((input) => (/^(Review this sales call|Revise the call review)/.test(input) ? REVIEW : PROPOSAL));

  const reviewQuote = await owner.query(api.callReviews.quote, { workspaceId });
  const asked = await owner.mutation(api.callReviews.request, { workspaceId, transcriptId, confirmedCredits: reviewQuote.maxCredits });
  expect(await finish(t, owner, workspaceId, asked.runId)).toBe("completed");
  const review = await owner.query(api.callReviews.review, { workspaceId, reviewId: asked.reviewId });
  expect(review).toMatchObject({ state: "ready", view: { checksPassed: true } });
  // A call review is internal: it asks for no approval. What it leads to does.
  expect((await owner.query(api.approvals.waiting, { workspaceId })).items).toEqual([]);

  const proposalQuote = await owner.query(api.proposals.quote, { workspaceId });
  const wanted = await owner.mutation(api.proposals.request, { workspaceId, reviewId: asked.reviewId, confirmedCredits: proposalQuote.maxCredits });
  expect(await finish(t, owner, workspaceId, wanted.runId)).toBe("completed");
  const proposalId = wanted.proposalId as Id<"proposals">;
  const row = (await t.run((ctx) => ctx.db.get(proposalId)))!;
  return { ...org, inputs, reviewId: asked.reviewId, proposalId, assetId: row.assetId!, projectId: row.projectId };
}

const approvalFor = async (caller: Caller, workspaceId: Id<"workspaces">) => (await caller.query(api.approvals.waiting, { workspaceId })).items[0];

describe("call review to proposal to approval", () => {
  it("runs the whole path: review, proposal, Admin approval, share, and the lead's acceptance", async () => {
    const t = makeTester();
    const s = await proposalFromCall(t);
    const { owner, admin, member, workspaceId, proposalId, assetId } = s;
    expect(s.inputs).toHaveLength(2);
    // The proposal points at a research project of its own, not at a client engagement.
    expect((await t.run((ctx) => ctx.db.get(s.projectId)))?.title).toMatch(/proposal/i);

    const before = await owner.query(api.proposals.proposal, { workspaceId, proposalId });
    expect(before).toMatchObject({ state: "ready", approved: false, view: { price: { title: "Reporting Review: $4,500" } } });
    expect(await message(owner.mutation(api.proposalPage.share, { workspaceId, proposalId }))).toMatch(/approves the proposal/);

    // A Member cannot approve, by either door. An Admin can.
    const waiting = await approvalFor(admin, workspaceId);
    await expect(member.mutation(api.approvals.decide, { workspaceId, approvalId: waiting.id, approve: true })).rejects.toThrow();
    await expect(member.mutation(api.assets.approve, { workspaceId, assetId })).rejects.toThrow();
    await admin.mutation(api.approvals.decide, { workspaceId, approvalId: waiting.id, approve: true });
    expect((await owner.query(api.proposals.proposal, { workspaceId, proposalId })).approved).toBe(true);

    const { url } = await owner.mutation(api.proposalPage.share, { workspaceId, proposalId });
    const token = url.split("/p/")[1];
    expect(await t.mutation(api.proposalPage.page, { secret: SECRET, token })).toMatchObject({ title: PROPOSAL.title, price: { title: "Reporting Review: $4,500" }, payment: "notSetUp", acceptedAt: null });
    await t.mutation(api.proposalPage.accept, { secret: SECRET, token, name: "Jordan Lee" });
    const after = (await t.run((ctx) => ctx.db.get(proposalId)))!;
    expect(after).toMatchObject({ acceptedName: "Jordan Lee" });
    expect(after.acceptedAt).toBeGreaterThanOrEqual(NOW);
    // No CRM step was carried out and nothing was sent.
    expect(await t.run((ctx) => ctx.db.query("crmActions").collect())).toEqual([]);
  });

  it("an edit closes the lead's page for good: it never shows wording other than what was approved", async () => {
    const t = makeTester();
    const { owner, admin, workspaceId, proposalId, assetId } = await proposalFromCall(t);
    await admin.mutation(api.approvals.decide, { workspaceId, approvalId: (await approvalFor(admin, workspaceId)).id, approve: true });
    const token = (await owner.mutation(api.proposalPage.share, { workspaceId, proposalId })).url.split("/p/")[1];

    expect((await t.mutation(api.proposalPage.page, { secret: SECRET, token }))?.price.title).toBe("Reporting Review: $4,500");

    await owner.mutation(api.assets.addVersion, { workspaceId, assetId, body: "# Reporting Review for Jordan\n\nReporting Review: $10,000", claims: [] });
    const closed = async () => {
      expect(await t.mutation(api.proposalPage.page, { secret: SECRET, token })).toBeNull();
      expect(await message(t.mutation(api.proposalPage.accept, { secret: SECRET, token, name: "Jordan Lee" }))).toBe(NOT_FOUND);
    };
    await closed();
    // An Admin approves $10,000. The page was written at $4,500, so it stays closed instead of coming back.
    await admin.mutation(api.approvals.decide, { workspaceId, approvalId: (await approvalFor(admin, workspaceId)).id, approve: true });
    expect(await owner.query(api.assets.get, { workspaceId, assetId })).toMatchObject({ status: "approved", currentVersion: 2 });
    await closed();
    expect(await owner.query(api.proposals.proposal, { workspaceId, proposalId })).toMatchObject({ approved: false, edited: true });
    expect(await message(owner.mutation(api.proposalPage.share, { workspaceId, proposalId }))).toMatch(/edited after it was written/);
    expect((await t.run((ctx) => ctx.db.get(proposalId)))?.acceptedAt).toBeUndefined();
  });

  it("an acceptance records the approved version the lead had in front of them", async () => {
    const t = makeTester();
    const { owner, admin, workspaceId, proposalId, assetId } = await proposalFromCall(t);
    await admin.mutation(api.approvals.decide, { workspaceId, approvalId: (await approvalFor(admin, workspaceId)).id, approve: true });
    const token = (await owner.mutation(api.proposalPage.share, { workspaceId, proposalId })).url.split("/p/")[1];
    await t.mutation(api.proposalPage.accept, { secret: SECRET, token, name: "Jordan Lee" });
    const { currentVersion } = await owner.query(api.assets.get, { workspaceId, assetId });
    expect(await t.run((ctx) => ctx.db.get(proposalId))).toMatchObject({ acceptedName: "Jordan Lee", acceptedVersion: currentVersion });
    expect((await owner.query(api.proposals.proposal, { workspaceId, proposalId })).share).toMatchObject({ acceptedVersion: currentVersion });
  });

  it("Gap: a Member is refused at the approvals queue but can decline the same draft on its own page", async () => {
    const t = makeTester();
    const { owner, member, workspaceId, assetId } = await proposalFromCall(t);
    const waiting = await approvalFor(owner, workspaceId);
    expect((await approvalFor(member, workspaceId)).canDecide).toBe(false);
    await expect(member.mutation(api.approvals.decide, { workspaceId, approvalId: waiting.id, approve: false, reason: "Wrong price" })).rejects.toThrow();
    await member.mutation(api.assets.reject, { workspaceId, assetId, reason: "Wrong price" });
    expect((await owner.query(api.assets.get, { workspaceId, assetId })).status).toBe("rejected");
    expect((await t.run((ctx) => ctx.db.get(waiting.id)))?.status).toBe("declined");
  });

  it("a declined proposal keeps its versions and cannot be shared", async () => {
    const t = makeTester();
    const { owner, admin, workspaceId, proposalId, assetId } = await proposalFromCall(t);
    await admin.mutation(api.approvals.decide, { workspaceId, approvalId: (await approvalFor(admin, workspaceId)).id, approve: false, reason: "Not ready" });
    expect(await message(owner.mutation(api.proposalPage.share, { workspaceId, proposalId }))).toMatch(/approves the proposal/);
    expect(await t.run((ctx) => ctx.db.query("assetVersions").withIndex("by_workspace_asset", (q) => q.eq("workspaceId", workspaceId).eq("assetId", assetId)).collect())).toHaveLength(1);
  });
});

// ---------- Client boundaries of Dealmaker's records ----------

const HIDDEN = "ZZHARBOR";

/** Two clients, a Member assigned to one of them, and Dealmaker's records for the other. */
async function hiddenClient(t: Tester) {
  const org = await organization(t, DEALMAKER);
  const { owner, workspaceId } = org;
  const aster = await owner.mutation(api.clients.create, { workspaceId, type: "business", name: "Aster Coaching", business: {} });
  const harbor = await owner.mutation(api.clients.create, { workspaceId, type: "business", name: `${HIDDEN} Dental`, business: {} });
  const milo = (await owner.query(api.settings.people, { workspaceId })).members.find((row) => row.name === "milo")!;
  await owner.mutation(api.clients.setAssigned, { workspaceId, clientId: aster, memberId: milo.id, assigned: true });
  const ids = await t.run(async (ctx) => {
    const base = { workspaceId, clientId: harbor };
    const made = { ...base, createdBy: "dana", createdAt: NOW };
    const project = () => ctx.db.insert("researchProjects", { ...made, title: `${HIDDEN} project`, objective: "", market: "", geography: "", competitors: [], platforms: ["customerData"], suppliedUrls: [], status: "draft", updatedAt: NOW });
    const itemId = await ctx.db.insert("playbookItems", { ...made, folder: "objections", kind: "objection", title: `${HIDDEN} objection`, body: "", source: { type: "person" }, basis: "firstParty", status: "active", updatedAt: NOW });
    const assetId = await ctx.db.insert("assets", { ...base, kind: "proposal", title: `${HIDDEN} proposal`, status: "approved", currentVersion: 1, createdAt: NOW });
    const callNotes = await ctx.db.insert("callNotes", { ...made, leadName: `${HIDDEN} lead`, outcome: "proposal", fit: [], objections: [], writtenBy: "Dana" });
    const callReviews = await ctx.db.insert("callReviews", { ...made, projectId: await project(), leadName: `${HIDDEN} lead`, status: "ready", view: { outcome: `${HIDDEN} outcome`, nextStep: "", checksPassed: true, fit: [], objections: [], commitments: [], coverage: [], updates: [], missing: [] } });
    const proposals = await ctx.db.insert("proposals", {
      ...made,
      projectId: await project(),
      reviewId: callReviews,
      leadName: `${HIDDEN} lead`,
      status: "ready",
      assetId,
      view: { title: `${HIDDEN} title`, intro: "", needs: [], package: { itemId, title: "", body: "" }, deliverables: [], price: { itemId, title: `${HIDDEN} price`, body: "" }, proof: [], nextSteps: [], closing: "", checksPassed: true, missing: [] },
    });
    const dealBriefings = await ctx.db.insert("dealBriefings", { ...made, projectId: await project(), leadName: `${HIDDEN} lead`, about: `${HIDDEN} about`, trigger: "request", status: "ready" });
    const objectionRuns = await ctx.db.insert("objectionRuns", { ...made, projectId: await project(), trigger: "request", status: "ready", checksPassed: true, tracks: [{ itemId, track: `${HIDDEN} track`, offer: [] }] });
    return { callNotes, callReviews, proposals, dealBriefings, objectionRuns };
  });
  return { ...org, aster, harbor, ids };
}

type Validator = { type: string; tableName?: string; value?: unknown };
type Spec = Record<string, { fieldType: Validator; optional: boolean }>;
type Registered = { isPublic?: boolean; isQuery?: boolean; isMutation?: boolean; exportArgs?: () => string; _handler?: (ctx: MutationCtx, args: unknown) => Promise<unknown> };

/** Every public query or mutation that takes one of these tables' ids, or a client. */
async function functionsTaking(kind: "isQuery" | "isMutation", ids: Record<string, string>) {
  const out: { name: string; fn: Registered; args: Spec }[] = [];
  for (const [path, load] of Object.entries(modules)) {
    if (path.includes("/_generated/")) continue;
    for (const [name, value] of Object.entries((await load()) as Record<string, unknown>)) {
      const fn = value as Registered;
      if (typeof value !== "function" || !fn.isPublic || !fn[kind] || !fn._handler) continue;
      const args = (JSON.parse(fn.exportArgs?.() ?? "{}").value ?? {}) as Spec;
      if (args.workspaceId && Object.values(args).some((arg) => arg.fieldType.type === "id" && ids[arg.fieldType.tableName ?? ""])) out.push({ name: `${path.slice(2, -3)}:${name}`, fn, args });
    }
  }
  return out;
}

function fill(spec: Spec, ids: Record<string, string>, workspaceId: string) {
  const out: Record<string, unknown> = {};
  for (const [field, { fieldType, optional }] of Object.entries(spec)) {
    if (fieldType.type === "id") {
      const id = fieldType.tableName === "workspaces" ? workspaceId : ids[fieldType.tableName ?? ""];
      if (id) out[field] = id;
    } else if (!optional) {
      out[field] = fieldType.type === "string" ? "text" : fieldType.type === "number" ? 20 : fieldType.type === "boolean" ? true : fieldType.type === "array" ? [] : fieldType.type === "literal" ? fieldType.value : fieldType.type === "union" ? (fieldType.value as Validator[])[0].value : {};
    }
  }
  return out;
}

describe("Dealmaker's records of a client the Member is not assigned to", () => {
  it("are behind the shared client guard, so a function cannot forget to check", () => {
    const guarded = new Set<string>(GUARDED);
    expect(["callNotes", "callReviews", "proposals", "dealBriefings", "objectionRuns"].filter((table) => !guarded.has(table))).toEqual([]);
  });

  it("do not show through any query or change through any mutation that takes their ids", { timeout: 30_000 }, async () => {
    const t = makeTester();
    const { owner, workspaceId, harbor, ids } = await hiddenClient(t);
    const given: Record<string, string> = { ...ids, clients: harbor };
    const queries = await functionsTaking("isQuery", given);
    const leaks: string[] = [];
    const ownerSees: string[] = [];
    for (const { name, fn, args } of queries) {
      const ask = async (who: string) => {
        try {
          return JSON.stringify(await t.withIdentity(person(who)).run((ctx) => fn._handler!(ctx as unknown as MutationCtx, fill(args, given, workspaceId)))) ?? "";
        } catch {
          return "";
        }
      };
      if ((await ask("milo")).includes(HIDDEN)) leaks.push(name);
      if ((await ask("dana")).includes(HIDDEN)) ownerSees.push(name);
    }
    expect(leaks).toEqual([]);
    // The Owner does see them through the same calls, so an empty list of leaks means something.
    expect(ownerSees).toEqual(expect.arrayContaining(["callNotes:get", "callNotes:recent", "callReviews:review", "callReviews:recent", "proposals:proposal", "proposals:forReview", "dealBriefings:brief"]));

    const snapshot = () => t.run(async (ctx) => JSON.stringify(await Promise.all(Object.values(ids).map((id) => ctx.db.get(id)))));
    const before = await snapshot();
    const mutations = await functionsTaking("isMutation", ids);
    expect(mutations.map((row) => row.name)).toEqual(expect.arrayContaining(["proposals:request", "proposalPage:share"]));
    const changed: string[] = [];
    for (const { name, fn, args } of mutations) {
      try {
        await t.withIdentity(person("milo")).run((ctx) => fn._handler!(ctx as unknown as MutationCtx, fill(args, given, workspaceId)));
      } catch {
        // Refused, which is what should happen.
      }
      if ((await snapshot()) !== before) changed.push(name);
    }
    expect(changed).toEqual([]);
    // Sharing is allowed to the Owner on the same record, so the refusals above are about the client.
    expect((await owner.mutation(api.proposalPage.share, { workspaceId, proposalId: ids.proposals })).url).toContain("/p/");
  });

  it("analysing a client's offer keeps their words on their own run, closed to that Member, and reads only their research", async () => {
    const t = makeTester();
    const { owner, member, workspaceId } = await organization(t, STRATEGIST);
    const harbor = await owner.mutation(api.clients.create, { workspaceId, type: "business", name: `${HIDDEN} Dental`, business: {} });
    await approvedResearch(t, workspaceId);
    const { cardId } = await owner.mutation(api.offers.saveVersion, { workspaceId, clientId: harbor, name: `${HIDDEN} implants`, price: "$4,000", included: ["Consultation"], guarantee: "", terms: "", targetCustomer: "" });
    // The organization's own report is about another business, so it is not enough.
    expect(await message(owner.mutation(api.offerRuns.analyse, { workspaceId, cardId }))).toMatch(/market report for this client first/);
    await t.run(async (ctx) => {
      const report = await ctx.db.query("assets").withIndex("by_workspace_kind", (q) => q.eq("workspaceId", workspaceId).eq("kind", "marketReport")).first();
      const { _id, _creationTime, createdByRun, ...rest } = report!;
      void [_id, _creationTime, createdByRun];
      await ctx.db.insert("assets", { ...rest, clientId: harbor });
    });

    // Neither side's approved research reaches the other's work.
    const clientsOf = (clientId?: Id<"clients">) => t.run(async (ctx) => (await approvedReportsFor(ctx, { workspaceId, clientId }, 5)).map((row) => row.clientId ?? null));
    expect(await clientsOf()).toEqual([null]);
    expect(await clientsOf(harbor)).toEqual([harbor]);

    const { runId } = await owner.mutation(api.offerRuns.analyse, { workspaceId, cardId });
    expect(await t.run((ctx) => ctx.db.get(runId))).toMatchObject({ clientId: harbor, clientAnswers: { offerDetails: expect.stringContaining(HIDDEN) } });
    expect(await message(member.query(api.runs.get, { workspaceId, runId }))).toBe(NOT_FOUND);
    expect(await owner.query(api.facts.list, { workspaceId })).toEqual([]);
  });

  it("an answer about a client stays on that client's run, and one about the organization is still remembered", async () => {
    const t = makeTester();
    const { owner, workspaceId } = await organization(t, STRATEGIST);
    const harbor = await owner.mutation(api.clients.create, { workspaceId, type: "business", name: "Harbor", business: {} });
    const waiting = (clientId?: Id<"clients">) =>
      t.run((ctx) =>
        ctx.db.insert("agentRuns", { workspaceId, ...(clientId ? { clientId } : {}), agentSlug: STRATEGIST, skillSlug: "offer-intelligence", status: "waiting", startedBy: "dana", inputRef: "offer-intelligence", startedAt: 1, costCents: 0, inputTokens: 0, outputTokens: 0, waitingFor: { questionId: "q", questionKey: "offerDetails", question: "What do they sell?", askedAt: 1 } }),
      );
    const theirs = await waiting(harbor);
    await owner.mutation(api.runs.answer, { workspaceId, runId: theirs, questionId: "q", answer: `${HIDDEN} implants, $4,000` });
    expect(await owner.query(api.facts.list, { workspaceId })).toEqual([]);
    const ours = await waiting();
    await owner.mutation(api.runs.answer, { workspaceId, runId: ours, questionId: "q", answer: "Our own retainer" });
    const read = (runId: Id<"agentRuns">) => t.run(async (ctx) => answerFor(ctx, (await ctx.db.get(runId))!, "offerDetails"));
    expect(await read(theirs)).toBe(`${HIDDEN} implants, $4,000`);
    expect(await read(ours)).toBe("Our own retainer");
    // A client nobody was asked about reads nothing, never the organization's answer.
    expect(await read(await waiting(harbor))).toBe("");
  });

  it("answers a hidden client's record exactly as a missing one", async () => {
    const t = makeTester();
    const { member, workspaceId, harbor, ids } = await hiddenClient(t);
    for (const work of [
      member.query(api.callNotes.get, { workspaceId, callNoteId: ids.callNotes }),
      member.query(api.callReviews.review, { workspaceId, reviewId: ids.callReviews }),
      member.query(api.proposals.proposal, { workspaceId, proposalId: ids.proposals }),
      member.query(api.dealBriefings.brief, { workspaceId, briefingId: ids.dealBriefings }),
      member.query(api.objectionPlaybook.view, { workspaceId, clientId: harbor }),
      member.mutation(api.proposalPage.share, { workspaceId, proposalId: ids.proposals }),
    ]) {
      expect(await message(work)).toBe(NOT_FOUND);
    }
  });
});
