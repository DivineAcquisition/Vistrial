/**
 * @vitest-environment edge-runtime
 *
 * Client engagements (docs/engineering-os/engagements.md): what may be linked, who may see it, what a milestone takes, and
 * what a client could be shown. Synthetic records only, and any request to the network fails the test.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import type { Doc, Id, TableNames } from "./_generated/dataModel";
import { looksLike, safeName } from "./engagementFiles";
import { EXPORT_TABLES } from "./lib/exportShape";
import type { LinkKind } from "./lib/engineeringOs/engagements/shapes";
import { NOT_FOUND } from "./lib/errors";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const LOCAL = "http://127.0.0.1:3210";
const NOW = Date.UTC(2026, 11, 23, 15);
const HOUR = 3_600_000;
const network = vi.fn(() => {
  throw new Error("Something asked the network.");
});
const person = (subject: string) => ({ subject, email: `${subject}@example.com`, name: subject, issuer: "https://clerk.vistrial.test", tokenIdentifier: `https://clerk.vistrial.test|${subject}`, secondFactor: true });

async function message(work: Promise<unknown>) {
  try {
    await work;
  } catch (error) {
    const data = (error as { data?: { message?: unknown } }).data;
    return typeof data?.message === "string" ? data.message : String(error);
  }
  throw new Error("expected a refusal");
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  network.mockClear();
  vi.stubGlobal("fetch", network);
  vi.stubEnv("CONVEX_CLOUD_URL", LOCAL);
  vi.stubEnv("ENGINEERING_OS", "development");
  vi.stubEnv("ENGINEERING_OS_DEPLOYMENT", LOCAL);
});
afterEach(() => {
  expect(network).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function world() {
  const t = convexTest(schema, modules);
  for (const name of ["dana", "kim", "rio", "sol"]) await t.withIdentity(person(name)).mutation(api.workspace.create, { name: `${name} and co` });
  const seeded = await t.mutation(internal.engineeringOsFixtures.seed, { target: LOCAL, operator: "dana", reader: "kim" });
  const [workspaceId, elsewhere] = seeded.fixtures.map((row) => row.workspaceId);
  const grants = await t.run(async (ctx) => {
    for (const [userId, role] of [["dana", "platform_admin"], ["kim", "platform_admin"], ["rio", "service_team"]] as const) await ctx.db.insert("staff", { userId, role });
    const grant = { workspaceId, reason: "Engagement test", startsAt: NOW, expiresAt: NOW + 72 * HOUR };
    const out: Record<string, Id<"staffAccessGrants">> = {};
    for (const staffUserId of ["dana", "kim", "rio"]) out[staffUserId] = await ctx.db.insert("staffAccessGrants", { ...grant, staffUserId });
    return out;
  });
  const [dana, kim, rio, sol] = ["dana", "kim", "rio", "sol"].map((name) => t.withIdentity(person(name)));
  const rows = <T extends TableNames>(table: T) => t.run((ctx) => ctx.db.query(table).collect()) as Promise<Doc<T>[]>;
  const all = await rows("engagements");
  const weekly = all.find((row) => row.workspaceId === workspaceId && row.title === "Weekly reporting")!;
  const followUp = all.find((row) => row.title === "Proposal follow-up")!;
  const theirs = all.find((row) => row.workspaceId === elsewhere)!;
  let count = 0;
  const op = () => `operation-${(count += 1)}`;
  const base = (engagementId: string = weekly._id) => ({ workspaceId, operationId: op(), engagementId });
  const get = (engagementId: string = weekly._id, who = dana) => who.query(api.engagements.get, { workspaceId, engagementId });
  const milestone = async (engagementId?: string) => (await get(engagementId)).milestones[0];
  const link = (kind: LinkKind, ref: string, more: { version?: number; mapping?: string; engagementId?: string; operationId?: string } = {}) => dana.mutation(api.engagements.link, { ...base(), kind, ref, ...more });
  const member = async (userId: string) => (await rows("members")).find((row) => row.workspaceId === workspaceId && row.userId === userId)!._id;
  const revise = (key: string, part: string, value: string | null) => t.mutation(internal.engineeringOsDirector.reviseSource, { target: LOCAL, workspaceId, key, part, text: value });
  const decide = async (key: string, result: "met" | "rejected" = "met", more: { digest?: string } = {}) => {
    const row = await milestone();
    return dana.mutation(api.engagements.reviewCriterion, { ...base(), milestoneId: row.id, key, digest: row.criteria.find((item) => item.key === key)!.digest, result, note: "Checked", ...more });
  };
  const unblock = async () => dana.mutation(api.engagements.setBlocker, { ...base(), milestoneId: (await milestone()).id, expectedRevision: (await milestone()).revision, blocker: null, reason: "Cleared" });
  const accept = async () => dana.mutation(api.engagements.acceptMilestone, { ...base(), milestoneId: (await milestone()).id, expectedRevision: (await milestone()).revision, note: "Good" });
  /** The manager says yes, that version is linked in place of the old one, and every criterion is judged met. */
  const readyToAccept = async () => {
    await revise("decision-1", "decision", "Approved: Lead 3's report may go, after a second look.");
    const old = (await get()).links.find((row) => row.flag === "approved" || row.title.startsWith("Manager"))!;
    const made = await link("source", "decision-1", { version: 2 });
    if (made.outcome !== "done") throw new Error(JSON.stringify(made));
    const row = await milestone();
    const criteria = row.criteria.map((item) => ({ key: item.key, condition: item.condition, required: item.required, evidence: item.key === "manager" ? [made.id!] : item.evidence.map(String) }));
    await dana.mutation(api.engagements.saveMilestone, { ...base(), milestoneId: row.id, expectedRevision: row.revision, title: row.title, deliverable: row.deliverable, ownerMemberId: row.owner.id, due: row.due, dependsOn: [], criteria, reason: "The manager looked again" });
    await unblock();
    for (const key of ["drafts", "dates", "manager"]) expect(await decide(key), key).toMatchObject({ outcome: "done" });
    return old;
  };
  const settle = async () => {
    for (let round = 0; round < 14; round += 1) {
      vi.advanceTimersByTime(1);
      await t.finishInProgressScheduledFunctions();
    }
  };
  /** A brief for this engagement, or for the client as a whole. */
  const makeBrief = async (engagementId?: string) => {
    const made = await dana.mutation(api.engineeringOsDirector.propose, { workspaceId, operationId: op(), clientId: weekly.clientId, request: "Prepare my discovery call", ceiling: 8, rehearse: false, ...(engagementId ? { engagementId } : {}) });
    if (made.outcome !== "proposed") throw new Error(JSON.stringify(made));
    const { digest } = await dana.query(api.engineeringOsDirector.view, { workspaceId, planRow: made.planRow });
    await dana.mutation(api.engineeringOsDirector.start, { workspaceId, operationId: op(), planRow: made.planRow, digest });
    await settle();
    return made.planRow;
  };
  return { t, workspaceId, elsewhere, grants, dana, kim, rio, sol, weekly, followUp, theirs, op, base, rows, get, milestone, link, member, revise, decide, unblock, accept, readyToAccept, settle, makeBrief };
}
type World = Awaited<ReturnType<typeof world>>;
const everything = (w: World) => w.t.run(async (ctx) => {
  const out: Record<string, string[]> = {};
  for (const table of Object.keys(schema.tables)) out[table] = (await ctx.db.query(table as TableNames).collect()).map((row) => JSON.stringify(row));
  return out;
});
const touched = (before: Record<string, string[]>, after: Record<string, string[]>) => Object.keys(after).filter((table) => JSON.stringify(before[table]) !== JSON.stringify(after[table])).sort();
const allPages = { numItems: 50, cursor: null };

describe("Meridian's two engagements", () => {
  it("opens on what was agreed, what is in the way and who can clear it, and what is behind it", async () => {
    const w = await world();
    const { client, engagements } = await w.dana.query(api.engagements.list, { workspaceId: w.workspaceId, clientId: w.weekly.clientId });
    expect(client.name).toBe("Meridian Advisory (fictional)");
    expect(engagements.map((row) => [row.title, row.owner, row.stage]).sort()).toEqual([["Proposal follow-up", "Morgan Lee (fictional)", "discovery"], ["Weekly reporting", "dana", "scoping"]]);
    const seen = await w.get();
    expect(seen.next).toMatchObject({ title: "Validate the first draft", due: null, owner: "dana", blocker: { reason: "The manager said no to sending Lead 3's report.", owner: "Morgan Lee (fictional)" } });
    expect(seen.links.map((row) => row.kind).sort()).toEqual(["assetVersion", "callReview", "proposal", "source", "source", "source", "source", "source", "source"]);
    expect(seen.links.filter((row) => row.flag === "missingDate").map((row) => row.title)).toEqual(["Lead 2's Friday report"]);
    expect(seen.links.filter((row) => row.flag === "denied").map((row) => row.title)).toEqual(["Manager's decision on Lead 3's report"]);
    expect(seen.links.find((row) => row.kind === "proposal")).toMatchObject({ detail: "Not accepted by the client", flag: null });
  });

  it("keeps the second free of everything about the first: records, dates, decisions, prices, events and counts", async () => {
    const w = await world();
    const seen = await w.get(w.followUp._id);
    expect(seen).toMatchObject({ title: "Proposal follow-up", owner: { name: "Morgan Lee (fictional)" }, links: [], pricing: null, disclosures: [], plans: [] });
    expect(seen.milestones.map((row) => row.title)).toEqual(["Review unanswered proposals"]);
    const events = await w.dana.query(api.engagements.timeline, { workspaceId: w.workspaceId, engagementId: w.followUp._id, paginationOpts: allPages });
    expect(events.page).toHaveLength(1);
    expect(JSON.stringify([seen, events])).not.toMatch(/report-|Lead \d|Friday|10,000|1000000|Validate the first draft/);
    expect((await w.dana.query(api.engagements.clientPreview, { workspaceId: w.workspaceId, engagementId: w.followUp._id })).lines).toEqual([]);
  });

  it("makes an engagement once, for a client and owner that hold, and nothing for a client by itself", async () => {
    const w = await world();
    const args = { ...w.base(), clientId: w.weekly.clientId, title: "Month-end close", objective: "Close in 3 days.", ownerMemberId: await w.member("kim"), nextDecision: "Agree what closed means.", targetDate: null };
    const { engagementId: _, ...input } = args;
    void _;
    const first = await w.dana.mutation(api.engagements.create, input);
    expect(first).toMatchObject({ outcome: "done" });
    expect(await w.dana.mutation(api.engagements.create, input)).toEqual(first);
    expect(await w.dana.mutation(api.engagements.create, { ...input, operationId: w.op() })).toMatchObject({ outcome: "refused", reason: "title_taken" });
    expect(await message(w.dana.mutation(api.engagements.create, { ...input, title: "Something else" }))).toContain("already used");
    // Not here, not active, not assigned to the client, or not a person at all.
    const outsider = (await w.rows("members")).find((row) => row.userId === "sol")!._id;
    const stranger = await w.t.run((ctx) => ctx.db.insert("members", { workspaceId: w.workspaceId, userId: "new", role: "member", displayName: "New", active: true }));
    for (const ownerMemberId of [outsider, stranger, "nobody"]) expect(await w.dana.mutation(api.engagements.create, { ...input, operationId: w.op(), title: "Another", ownerMemberId })).toMatchObject({ outcome: "refused", reason: "owner_not_allowed" });
    expect(await message(w.dana.mutation(api.engagements.create, { ...input, operationId: w.op(), targetDate: "2026-02-31" }))).toBe("That is not a date.");
    expect((await w.rows("engagements")).filter((row) => row.workspaceId === w.workspaceId)).toHaveLength(3);
  });
});

describe("what may be linked", () => {
  /** Adds a review and a proposal written from it, with each part changed as asked. */
  const sales = (w: World, more: { reviewClient?: Id<"clients"> | null; proposalClient?: Id<"clients"> | null; projectClient?: Id<"clients"> | null } = {}) =>
    w.t.run(async (ctx) => {
      const of = (value: Id<"clients"> | null | undefined) => (value === null ? {} : { clientId: value ?? w.weekly.clientId });
      const project = (client: Id<"clients"> | null | undefined) => ctx.db.insert("researchProjects", { workspaceId: w.workspaceId, ...of(client), title: "P", objective: "", market: "", geography: "", competitors: [], platforms: ["customerData"], suppliedUrls: [], status: "draft", createdBy: "x", createdAt: 1, updatedAt: 1 });
      const reviewId = await ctx.db.insert("callReviews", { workspaceId: w.workspaceId, ...of(more.reviewClient), projectId: await project(more.projectClient === undefined ? more.reviewClient : more.projectClient), leadName: "Ana", status: "ready", createdBy: "x", createdAt: 1 });
      const proposalId = await ctx.db.insert("proposals", { workspaceId: w.workspaceId, ...of(more.proposalClient === undefined ? more.reviewClient : more.proposalClient), projectId: await project(more.proposalClient === undefined ? more.reviewClient : more.proposalClient), reviewId, leadName: "Ana", status: "ready", createdBy: "x", createdAt: 1 });
      return { reviewId, proposalId };
    });
  const otherClient = (w: World) => w.t.run(async (ctx) => {
    const clientId = await ctx.db.insert("clients", { workspaceId: w.workspaceId, type: "business", name: "Meridian Advisory (fictional)", normalizedName: "meridian advisory (fictional)", status: "active", createdBy: "x", createdAt: 1, updatedAt: 1 });
    for (const row of await ctx.db.query("members").collect()) if (row.workspaceId === w.workspaceId) await ctx.db.insert("clientAssignments", { workspaceId: w.workspaceId, clientId, memberId: row._id, assignedBy: "x", assignedAt: 1 });
    return clientId;
  });

  it("takes a second review and its proposal, once each, and leaves the first and the records alone", async () => {
    const w = await world();
    const { reviewId, proposalId } = await sales(w);
    expect(await w.link("proposal", proposalId)).toMatchObject({ outcome: "refused", reason: "review_not_linked" });
    const before = await everything(w);
    const made = await w.link("callReview", reviewId);
    expect(await w.link("callReview", reviewId)).toMatchObject({ outcome: "done", id: made.outcome === "done" ? made.id : "" });
    expect(await w.link("proposal", proposalId)).toMatchObject({ outcome: "done" });
    expect(touched(before, await everything(w))).toEqual(["auditLog", "engagementLinks", "engineeringOsEvents"]);
    expect((await w.get()).links.filter((row) => row.kind === "proposal")).toHaveLength(2);
    // One home at a time.
    expect(await w.link("callReview", reviewId, { engagementId: w.followUp._id })).toMatchObject({ outcome: "refused", reason: "linked_elsewhere" });
  });

  it("refuses another client's record, the organization's own, and one whose parts disagree", async () => {
    const w = await world();
    const other = await otherClient(w);
    const cases: [Awaited<ReturnType<typeof sales>>, string, string][] = [
      [await sales(w, { reviewClient: other }), "another_client", "another_client"],
      [await sales(w, { reviewClient: null }), "organization_only", "organization_only"],
      [await sales(w, { proposalClient: other }), "done", "not_found"],
      [await sales(w, { projectClient: other }), "not_found", "not_found"],
    ];
    const before = (await w.rows("callReviews")).map((row) => JSON.stringify(row));
    for (const [{ reviewId, proposalId }, review, proposal] of cases) {
      const said = await w.link("callReview", reviewId);
      expect(said.outcome === "refused" ? said.reason : said.outcome).toBe(review);
      expect(await w.link("proposal", proposalId)).toMatchObject({ outcome: "refused", reason: proposal });
    }
    // The organization's review is still the organization's.
    expect((await w.rows("callReviews")).map((row) => JSON.stringify(row))).toEqual(before);
    // An id of the wrong kind, a made-up one, and one from the other workspace.
    const theirs = await w.t.run((ctx) => ctx.db.insert("leads", { workspaceId: w.elsewhere, createdAt: 1 }));
    for (const [kind, ref] of [["callReview", cases[0][0].proposalId], ["proposal", "nothing"], ["lead", theirs]] as const) expect(await w.link(kind, ref, { mapping: "It is them" })).toMatchObject({ outcome: "refused", reason: "not_found" });
    await expect(w.dana.mutation(api.engagements.link, { ...w.base(), kind: "transcript" as never, ref: "x" })).rejects.toThrow();
  });

  it("links a lead only with a person's reason, keeps that reason, and never across clients", async () => {
    const w = await world();
    const lead = (await w.rows("leads")).find((row) => row.workspaceId === w.workspaceId)!;
    expect(await w.link("lead", lead._id)).toMatchObject({ outcome: "refused", reason: "needs_mapping" });
    expect(await w.link("lead", lead._id, { mapping: "Priya works at Meridian" })).toMatchObject({ outcome: "done" });
    expect((await w.get()).links.find((row) => row.kind === "lead")).toMatchObject({ mapping: "Priya works at Meridian" });
    expect(await w.rows("leads")).toContainEqual(lead);
    // Someone else's lead is not theirs to link, under the rules leads already have.
    const hidden = await w.t.run(async (ctx) => ctx.db.insert("leads", { workspaceId: w.workspaceId, createdAt: 1 }));
    expect(await w.link("lead", hidden, { mapping: "It is them" })).toMatchObject({ outcome: "refused", reason: "not_found" });
    const other = await otherClient(w);
    const made = await w.dana.mutation(api.engagements.create, { workspaceId: w.workspaceId, operationId: w.op(), clientId: other, title: "Other", objective: "Other", ownerMemberId: await w.member("dana"), nextDecision: "Other", targetDate: null });
    if (made.outcome !== "done") throw new Error("no engagement");
    expect(await w.link("lead", lead._id, { engagementId: made.id!, mapping: "It is them" })).toMatchObject({ outcome: "refused", reason: "another_client" });
  });

  it("counts the same report once, whatever it is called when it comes again", async () => {
    const w = await world();
    const before = (await w.get()).links;
    const first = before.find((row) => row.title === "Lead 1's Friday report")!;
    expect(await w.link("source", "report-2", { version: 1 })).toMatchObject({ outcome: "done", id: first.id });
    expect((await w.get()).links).toHaveLength(before.length);
    expect(await w.link("source", "report-2", { version: 9 })).toMatchObject({ outcome: "refused", reason: "not_found" });
  });

  it("takes only the approved version of a document, and says when there is a newer one", async () => {
    const w = await world();
    const asset = (await w.rows("assets")).find((row) => row.workspaceId === w.workspaceId)!;
    await w.t.run(async (ctx) => {
      await ctx.db.insert("assetVersions", { workspaceId: w.workspaceId, assetId: asset._id, version: 2, body: "New", createdBy: "person" });
      await ctx.db.patch(asset._id, { currentVersion: 2, status: "needsReview" });
    });
    expect((await w.get()).links.find((row) => row.kind === "assetVersion")).toMatchObject({ version: 1, newer: 2, flag: null });
    expect(await w.link("assetVersion", asset._id, { version: 2 })).toMatchObject({ outcome: "refused", reason: "not_approved" });
    await w.t.run((ctx) => ctx.db.patch(asset._id, { status: "approved" }));
    expect(await w.link("assetVersion", asset._id, { version: 2 })).toMatchObject({ outcome: "done" });
    // The earlier one is still there. Neither took the other's place.
    expect((await w.get()).links.filter((row) => row.kind === "assetVersion").map((row) => row.version).sort()).toEqual([1, 2]);
  });

  it("unlinking ends the pointer and keeps the record, the row and the history", async () => {
    const w = await world();
    const seen = await w.get();
    const [review, proposal] = ["callReview", "proposal"].map((kind) => seen.links.find((row) => row.kind === kind)!);
    expect(await w.dana.mutation(api.engagements.unlink, { ...w.base(), linkId: review.id, reason: "Wrong call" })).toMatchObject({ outcome: "refused", reason: "proposal_rests_on_it" });
    const records = [await w.rows("proposals"), await w.rows("callReviews")];
    expect(await w.dana.mutation(api.engagements.unlink, { ...w.base(), linkId: proposal.id, reason: "Wrong one" })).toMatchObject({ outcome: "done" });
    expect([await w.rows("proposals"), await w.rows("callReviews")]).toEqual(records);
    expect((await w.get()).links.some((row) => row.id === proposal.id)).toBe(false);
    expect(await message(w.dana.query(api.engagements.linked, { workspaceId: w.workspaceId, engagementId: w.weekly._id, linkId: proposal.id }))).toBe(NOT_FOUND);
    expect((await w.rows("engagementLinks")).find((row) => row._id === proposal.id)).toMatchObject({ state: "unlinked", removedBy: "dana" });
    const events = await w.dana.query(api.engagements.timeline, { workspaceId: w.workspaceId, engagementId: w.weekly._id, topic: "evidence", paginationOpts: allPages });
    expect(events.page[0]).toMatchObject({ summary: "Proposal: Priya Shah (fictional) was unlinked. The record itself was not changed.", reason: "Wrong one", by: "dana" });
    // Linking it again is a new decision beside the old one.
    expect(await w.link("proposal", (await w.rows("proposals")).find((row) => row.workspaceId === w.workspaceId)!._id)).toMatchObject({ outcome: "done" });
    expect((await w.rows("engagementLinks")).filter((row) => row.kind === "proposal")).toHaveLength(2);
  });

  it("offers records to choose from with what is in the way, names no hidden one, and chooses none", async () => {
    const w = await world();
    const other = await sales(w, { reviewClient: await otherClient(w) });
    const own = await sales(w, { reviewClient: null });
    const pick = (kind: LinkKind) => w.dana.query(api.engagements.candidates, { workspaceId: w.workspaceId, engagementId: w.followUp._id, kind });
    const reviews = await pick("callReview");
    expect(reviews.map((row) => [row.stop, row.linked])).toEqual([["linked_elsewhere", false]]);
    expect(reviews.some((row) => [other.reviewId, own.reviewId].includes(row.ref as never))).toBe(false);
    expect((await pick("source")).map((row) => [row.ref, row.version]).sort()[0]).toEqual(["decision-1", 1]);
    expect((await pick("lead")).map((row) => row.stop)).toEqual(["needs_mapping"]);
  });
});

describe("Director's brief", () => {
  it("made in an engagement reads only what is linked there, and lands there once", async () => {
    const w = await world();
    const planRow = await w.makeBrief(w.weekly._id);
    const plan = await w.dana.query(api.engineeringOsDirector.view, { workspaceId: w.workspaceId, planRow });
    expect(plan).toMatchObject({ engagement: { id: w.weekly._id, title: "Weekly reporting" }, run: { status: "complete" } });
    expect(plan.sources.map((row) => row.key)).not.toContain("report-2");
    const briefs = (await w.get()).links.filter((row) => row.kind === "brief");
    expect(briefs).toMatchObject([{ plan: planRow, version: 1, by: "dana" }]);
    expect((await w.get()).plans).toHaveLength(1);
    expect((await w.get(w.followUp._id)).links).toEqual([]);
    expect(await w.link("brief", planRow, { version: 1, engagementId: w.followUp._id })).toMatchObject({ outcome: "refused" });
    // With nothing linked there is nothing to read, and it says so instead of looking wider.
    expect(await w.dana.mutation(api.engineeringOsDirector.propose, { workspaceId: w.workspaceId, operationId: w.op(), clientId: w.weekly.clientId, engagementId: w.followUp._id, request: "Prepare my discovery call", ceiling: 8, rehearse: false })).toMatchObject({ outcome: "missing" });
  });

  it("made for another engagement is refused even for the same client, and an older one is linked by a person", async () => {
    const w = await world();
    const mine = await w.makeBrief(w.weekly._id);
    const link = (await w.get()).links.find((row) => row.kind === "brief")!;
    await w.dana.mutation(api.engagements.unlink, { ...w.base(), linkId: link.id, reason: "To try it elsewhere" });
    expect(await w.link("brief", mine, { version: 1, engagementId: w.followUp._id })).toMatchObject({ outcome: "refused", reason: "made_for_another" });
    const older = await w.makeBrief();
    for (const id of [w.weekly._id, w.followUp._id]) expect((await w.get(id)).links.some((row) => row.plan === older)).toBe(false);
    expect(await w.link("brief", older, { version: 1, engagementId: w.followUp._id })).toMatchObject({ outcome: "done" });
    // One that never finished, or whose plan was changed since, is not a brief.
    await w.t.run((ctx) => ctx.db.patch(older, { digest: "changed" }));
    expect((await w.get(w.followUp._id)).links.find((row) => row.kind === "brief")).toMatchObject({ readable: false, title: "No longer available", plan: null });
  });

  it("stops when its engagement closes, and cannot be moved to another by a revision", async () => {
    const w = await world();
    const made = await w.dana.mutation(api.engineeringOsDirector.propose, { workspaceId: w.workspaceId, operationId: w.op(), clientId: w.weekly.clientId, engagementId: w.weekly._id, request: "Prepare my discovery call", ceiling: 8, rehearse: true });
    if (made.outcome !== "proposed") throw new Error("no plan");
    const revise = (engagementId?: string) => w.dana.mutation(api.engineeringOsDirector.propose, { workspaceId: w.workspaceId, operationId: w.op(), clientId: w.weekly.clientId, request: "Prepare my discovery call", ceiling: 9, rehearse: true, revises: { planRow: made.planRow }, ...(engagementId ? { engagementId } : {}) });
    for (const id of [undefined, w.followUp._id]) expect(await revise(id)).toMatchObject({ outcome: "refused", reason: "made_for_another" });
    expect(await message(revise(w.theirs._id))).toBe(NOT_FOUND);
    const { digest } = await w.dana.query(api.engineeringOsDirector.view, { workspaceId: w.workspaceId, planRow: made.planRow });
    await w.dana.mutation(api.engineeringOsDirector.start, { workspaceId: w.workspaceId, operationId: w.op(), planRow: made.planRow, digest });
    await w.settle();
    await w.dana.mutation(api.engagements.move, { ...w.base(), expectedRevision: 1, to: "archived", reason: "On hold" });
    expect(await w.dana.mutation(api.engineeringOsDirector.retry, { workspaceId: w.workspaceId, operationId: w.op(), planRow: made.planRow, step: "checks", attempt: 2 })).toMatchObject({ outcome: "refused", reason: "engagement_closed" });
    expect((await w.rows("engagementLinks")).filter((row) => row.kind === "brief")).toEqual([]);
  });
});

describe("the milestone", () => {
  it("cannot be accepted while the manager's answer is no, whoever clears the blocker", async () => {
    const w = await world();
    expect((await w.milestone()).stops.sort()).toEqual(["criteria_open", "evidence_denied", "milestone_blocked"]);
    expect(await w.decide("drafts")).toMatchObject({ outcome: "done" });
    expect(await w.decide("dates")).toMatchObject({ outcome: "done" });
    expect(await w.decide("manager")).toMatchObject({ outcome: "refused", reason: "evidence_denied" });
    expect(await w.accept()).toMatchObject({ outcome: "refused", reason: "milestone_blocked" });
    await w.unblock();
    expect(await w.accept()).toMatchObject({ outcome: "refused", reason: "evidence_denied" });
    expect(await w.milestone()).toMatchObject({ status: "open", acceptances: [], due: null });
  });

  it("is accepted once every criterion is judged on current evidence, and sends and starts nothing", async () => {
    const w = await world();
    await w.readyToAccept();
    const before = await everything(w);
    const scheduled = () => w.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    const jobs = await scheduled();
    expect(await w.accept()).toMatchObject({ outcome: "done" });
    expect(touched(before, await everything(w))).toEqual(["auditLog", "engagementMilestones", "engineeringOsEvents"]);
    expect(await scheduled()).toEqual(jobs);
    const row = await w.milestone();
    expect(row).toMatchObject({ status: "accepted", acceptances: [{ by: "dana", reopened: null }] });
    expect(row.acceptances[0].criteria).toHaveLength(3);
    // Ours, not the client's.
    expect((await w.get()).links.find((item) => item.kind === "proposal")!.flag).toBeNull();
    expect((await w.get()).stages.find((item) => item.to === "delivery")!.stop).toBe("no_accepted_proposal");
  });

  it("counts no decision on evidence or words that have changed since", async () => {
    const w = await world();
    const digest = (await w.milestone()).criteria[1].digest;
    expect(await w.decide("dates")).toMatchObject({ outcome: "done" });
    await w.revise("report-3", "due", "Tuesday, December 22");
    const row = await w.milestone();
    expect(row.criteria[1]).toMatchObject({ state: "stale", stop: "evidence_changed", review: { result: "met", by: "dana" } });
    expect(await w.decide("dates", "met", { digest })).toMatchObject({ outcome: "stale" });
    expect(await w.decide("dates")).toMatchObject({ outcome: "refused", reason: "evidence_changed" });
    // The new version is linked in its place, and judged. Then one is unlinked under it.
    const second = await w.link("source", "report-3", { version: 2 });
    if (second.outcome !== "done") throw new Error("not linked");
    const evidence = (key: string, ids: string[]) => ids.map((id) => ((row.criteria.find((item) => item.key === "dates")!.evidence as string[]).includes(id) ? second.id! : id));
    await w.dana.mutation(api.engagements.saveMilestone, { ...w.base(), milestoneId: row.id, expectedRevision: row.revision, title: row.title, deliverable: row.deliverable, ownerMemberId: row.owner.id, due: null, dependsOn: [], criteria: row.criteria.map((item) => ({ key: item.key, condition: item.condition, required: true, evidence: evidence(item.key, item.evidence) })), reason: "Lead 2 sent a date" });
    expect(await w.decide("drafts")).toMatchObject({ outcome: "done" });
    expect((await w.milestone()).criteria[1].state).toBe("stale");
    const report = (await w.get()).links.find((item) => item.title === "Lead 1's Friday report")!;
    await w.dana.mutation(api.engagements.unlink, { ...w.base(), linkId: report.id, reason: "Not theirs" });
    expect((await w.milestone()).criteria[0]).toMatchObject({ state: "stale", stop: "evidence_gone" });
  });

  it("keeps a rejection with its reason, and asks for evidence before anything is met", async () => {
    const w = await world();
    expect(await w.decide("drafts", "rejected")).toMatchObject({ outcome: "done" });
    expect((await w.milestone()).criteria[0]).toMatchObject({ state: "rejected", review: { note: "Checked", by: "dana" } });
    const row = await w.milestone(w.followUp._id);
    expect(await w.dana.mutation(api.engagements.reviewCriterion, { ...w.base(w.followUp._id), milestoneId: row.id, key: "owned", digest: row.criteria[0].digest, result: "met", note: "Fine" })).toMatchObject({ outcome: "refused", reason: "no_evidence" });
    // A milestone, criterion or evidence of the other engagement is not found from this one.
    expect(await message(w.dana.mutation(api.engagements.acceptMilestone, { ...w.base(), milestoneId: row.id, expectedRevision: 1, note: "Fine" }))).toBe(NOT_FOUND);
    const evidence = (await w.get()).links[0].id;
    expect(await w.dana.mutation(api.engagements.saveMilestone, { ...w.base(w.followUp._id), milestoneId: row.id, expectedRevision: 1, title: row.title, deliverable: row.deliverable, ownerMemberId: row.owner.id, due: null, dependsOn: [], criteria: [{ condition: "Borrowed", required: true, evidence: [evidence] }], reason: "To borrow" })).toMatchObject({ outcome: "refused", reason: "evidence_not_linked" });
  });

  it("opened again keeps who accepted it and on what, and is judged afresh", async () => {
    const w = await world();
    await w.readyToAccept();
    await w.accept();
    const { id, revision } = await w.milestone();
    expect(await w.dana.mutation(api.engagements.reopenMilestone, { ...w.base(), milestoneId: id, expectedRevision: revision, reason: "A lead was missed" })).toMatchObject({ outcome: "done" });
    const row = await w.milestone();
    expect(row).toMatchObject({ status: "open", acceptances: [{ by: "dana", reopened: { by: "dana", reason: "A lead was missed" } }] });
    expect(row.criteria.map((item) => item.state)).toEqual(["waiting", "waiting", "waiting"]);
    for (const key of ["drafts", "dates", "manager"]) await w.decide(key);
    await w.accept();
    expect((await w.milestone()).acceptances).toHaveLength(2);
  });

  it("waits for the ones before it, and never for itself", async () => {
    const w = await world();
    const first = await w.milestone();
    const save = (more: object) => w.dana.mutation(api.engagements.saveMilestone, { ...w.base(), title: "Send the first report", deliverable: "1 report", ownerMemberId: first.owner.id, due: "2027-01-15", dependsOn: [first.id], criteria: [{ condition: "It went", required: true, evidence: [] }], reason: "Next step", ...more } as never);
    const made = (await save({})) as { outcome: string; id: string };
    expect(made.outcome).toBe("done");
    expect((await w.get()).milestones[1].stops).toContain("waits_for_another");
    expect(await save({ milestoneId: first.id, expectedRevision: first.revision, dependsOn: [made.id] })).toMatchObject({ outcome: "refused", reason: "bad_dependency" });
    expect(await save({ milestoneId: first.id, expectedRevision: first.revision, dependsOn: [first.id] })).toMatchObject({ outcome: "refused", reason: "bad_dependency" });
  });
});

describe("moving on", () => {
  const move = (w: World, to: Doc<"engagements">["stage"], expectedRevision: number) => w.dana.mutation(api.engagements.move, { ...w.base(), to, expectedRevision, reason: "For the test" });

  it("reaches delivery only on a proposal the client accepted, whatever was approved inside", async () => {
    const w = await world();
    expect((await w.get()).pricing).toMatchObject({ priceCents: 1_000_000, directCostCents: 250_000, by: "dana" });
    expect(await move(w, "delivery", 1)).toMatchObject({ outcome: "refused", reason: "no_accepted_proposal" });
    const proposal = (await w.rows("proposals")).find((row) => row.workspaceId === w.workspaceId)!;
    await w.t.run((ctx) => ctx.db.patch(proposal._id, { acceptedAt: NOW, acceptedName: "Priya Shah", acceptedVersion: 1 }));
    expect(await move(w, "delivery", 1)).toMatchObject({ outcome: "done" });
    expect(await move(w, "completed", 2)).toMatchObject({ outcome: "refused", reason: "milestones_open" });
    expect(await move(w, "discovery", 2)).toMatchObject({ outcome: "refused", reason: "not_a_step" });
  });

  it("archives without losing anything, changes nothing while archived, and goes back where it was", async () => {
    const w = await world();
    const kept = { links: await w.rows("engagementLinks"), milestones: await w.rows("engagementMilestones") };
    expect(await move(w, "archived", 1)).toMatchObject({ outcome: "done" });
    expect({ links: await w.rows("engagementLinks"), milestones: await w.rows("engagementMilestones") }).toEqual(kept);
    expect((await w.get()).closed).toBe("engagement_closed");
    for (const work of [w.link("source", "report-2", { version: 1 }), w.decide("drafts"), w.accept(), w.unblock()]) expect(await work).toMatchObject({ outcome: "refused", reason: "engagement_closed" });
    expect((await w.get()).stages.map((row) => row.to)).toEqual(["scoping"]);
    expect(await move(w, "scoping", 2)).toMatchObject({ outcome: "done" });
  });

  it("lets one of two edits through and tells the other to look again", async () => {
    const w = await world();
    const edit = async (who: World["dana"], title: string, revision = 1) => who.mutation(api.engagements.update, { ...w.base(), expectedRevision: revision, title, objective: w.weekly.objective, ownerMemberId: await w.member("kim"), nextDecision: w.weekly.nextDecision, targetDate: "2027-02-01", reason: "Kim takes it on" });
    expect(await edit(w.dana, "Weekly reports")).toMatchObject({ outcome: "done" });
    expect(await edit(w.kim, "Friday reports")).toMatchObject({ outcome: "stale" });
    expect((await w.get()).title).toBe("Weekly reports");
    const [event] = (await w.dana.query(api.engagements.timeline, { workspaceId: w.workspaceId, engagementId: w.weekly._id, topic: "engagement", paginationOpts: allPages })).page;
    expect(event).toMatchObject({ summary: "Title: Weekly reporting to Weekly reports. Owner: dana to kim. Target date: not set to 2027-02-01.", reason: "Kim takes it on", revision: 2 });
  });

  it("changes nothing for an archived client, and still opens", async () => {
    const w = await world();
    await w.t.run((ctx) => ctx.db.patch(w.weekly.clientId, { status: "archived" }));
    expect(await w.get()).toMatchObject({ closed: "client_archived", client: { archived: true } });
    expect(await w.accept()).toMatchObject({ outcome: "refused", reason: "client_archived" });
    expect(await w.dana.query(api.engagements.list, { workspaceId: w.workspaceId, clientId: w.weekly.clientId })).toMatchObject({ mayCreate: false, owners: [] });
  });
});

describe("what a client could be shown", () => {
  const preview = (w: World) => w.dana.query(api.engagements.clientPreview, { workspaceId: w.workspaceId, engagementId: w.weekly._id });
  const text = async (w: World, audience: "internal" | "client") => (await w.dana.query(api.engagements.exportOf, { workspaceId: w.workspaceId, engagementId: w.weekly._id, audience })).text;
  const decideOn = async (w: World, name: string, to: "approved" | "declined" | "withdrawn", digest?: string) => {
    const row = (await w.get()).disclosures.filter((item) => item.name === name).at(-1)!;
    return w.dana.mutation(api.engagements.decideDisclosure, { ...w.base(), disclosureId: row.id, digest: digest ?? row.digest, to, reason: "Read it" });
  };

  it("is only the lines a person approved, with no price until that is approved apart, and never a cost", async () => {
    const w = await world();
    expect(await preview(w)).toEqual({ client: "Meridian Advisory (fictional)", lines: [{ title: "Validate the first draft", words: "We are checking the first drafts with your managers.", at: expect.any(Number) }] });
    expect(await decideOn(w, "Price", "approved")).toMatchObject({ outcome: "done" });
    expect((await preview(w)).lines.map((row) => [row.title, row.words])).toEqual([["Validate the first draft", "We are checking the first drafts with your managers."], ["Price", "$10,000"]]);
    for (const seen of [JSON.stringify(await preview(w)), await text(w, "client")]) expect(seen).not.toMatch(/2,?500|250000|cost|margin|Lead \d|denied|said no|Weekly reporting|dana|Morgan|Priya|_id|digest|report-/i);
    expect(await text(w, "internal")).toContain("Internal. Not for the client.");
    // Costs are for the page alone. No file has them.
    expect(await text(w, "internal")).not.toMatch(/2,?500|250000/);
  });

  it("drops a line the moment what is behind it changes, until someone approves it again", async () => {
    const w = await world();
    const row = await w.milestone();
    await w.dana.mutation(api.engagements.saveMilestone, { ...w.base(), milestoneId: row.id, expectedRevision: row.revision, title: row.title, deliverable: "Something else", ownerMemberId: row.owner.id, due: null, dependsOn: [], criteria: row.criteria.map((item) => ({ key: item.key, condition: item.condition, required: true, evidence: item.evidence })), reason: "Changed our minds" });
    expect((await preview(w)).lines).toEqual([]);
    expect((await w.get()).disclosures[0].state).toBe("outOfDate");
    expect(await w.dana.mutation(api.engagements.askDisclosure, { ...w.base(), subject: { kind: "milestone", id: row.id }, words: "Drafts are being checked." })).toMatchObject({ outcome: "done" });
    expect((await preview(w)).lines).toEqual([]);
    expect(await decideOn(w, "Validate the first draft", "approved", "an-old-digest")).toMatchObject({ outcome: "stale" });
    expect(await decideOn(w, "Validate the first draft", "approved")).toMatchObject({ outcome: "done" });
    expect((await preview(w)).lines.map((item) => item.words)).toEqual(["Drafts are being checked."]);
    expect(await decideOn(w, "Validate the first draft", "withdrawn")).toMatchObject({ outcome: "done" });
    expect((await preview(w)).lines).toEqual([]);
  });

  it("cannot be asked to show a call, a lead, a brief, a note, a file or anything of another engagement", async () => {
    const w = await world();
    const ask = (subject: object, engagementId: string = w.weekly._id) => w.dana.mutation(api.engagements.askDisclosure, { ...w.base(engagementId), subject: subject as never, words: "Look" });
    for (const row of (await w.get()).links.filter((item) => item.kind !== "assetVersion")) expect(await ask({ kind: "document", id: row.id }), row.kind).toMatchObject({ outcome: "refused", reason: "not_for_clients" });
    expect(await ask({ kind: "milestone", id: (await w.milestone()).id }, w.followUp._id)).toMatchObject({ outcome: "refused", reason: "not_for_clients" });
    expect(await ask({ kind: "price" }, w.followUp._id)).toMatchObject({ outcome: "refused", reason: "not_for_clients" });
    await expect(ask({ kind: "cost" })).rejects.toThrow();
    const document = (await w.get()).links.find((item) => item.kind === "assetVersion")!;
    expect(await ask({ kind: "document", id: document.id })).toMatchObject({ outcome: "done" });
  });

  it("filters the timeline before it cuts pages, in one steady order", async () => {
    const w = await world();
    for (const key of ["drafts", "dates"]) await w.decide(key);
    const read = (more: object) => w.dana.query(api.engagements.timeline, { workspaceId: w.workspaceId, engagementId: w.weekly._id, ...more } as never) as Promise<{ page: { id: string; topic: string; audience: string }[]; isDone: boolean; continueCursor: string }>;
    const whole = (await read({ paginationOpts: allPages })).page;
    const pieces: string[] = [];
    for (let cursor: string | null = null, done = false; !done; ) {
      const next = await read({ paginationOpts: { numItems: 2, cursor } });
      pieces.push(...next.page.map((row) => row.id));
      [cursor, done] = [next.continueCursor, next.isDone];
    }
    expect(pieces).toEqual(whole.map((row) => row.id));
    const delivery = (await read({ topic: "delivery", paginationOpts: { numItems: 2, cursor: null } })).page;
    expect(delivery.map((row) => row.topic)).toEqual(["delivery", "delivery"]);
    expect((await read({ clientOnly: true, paginationOpts: allPages })).page.map((row) => row.audience)).toEqual(["client"]);
  });
});

describe("files", () => {
  const PDF = new TextEncoder().encode("%PDF-1.7 an invented file").buffer as ArrayBuffer;
  const add = (w: World, more: object = {}, who = w.dana) => who.action(api.engagementFiles.add, { ...w.base(), name: "notes.pdf", type: "application/pdf", bytes: PDF, ...more } as never) as Promise<{ outcome: string; id: string }>;
  const read = (w: World, linkId: string, who = w.dana, more: object = {}) => who.action(api.engagementFiles.read, { workspaceId: w.workspaceId, engagementId: w.weekly._id, linkId, ...more });
  const stored = (w: World) => w.t.run((ctx) => ctx.db.system.query("_storage").collect());

  it("keeps one copy however often it is sent, and hands it back to someone who may read it", async () => {
    const w = await world();
    const operationId = "same-upload-1";
    const [one, two] = [await add(w, { operationId }), await add(w, { operationId })];
    expect(two).toEqual(one);
    expect(await stored(w)).toHaveLength(1);
    const back = await read(w, one.id);
    expect([back.name, back.type, new TextDecoder().decode(back.bytes)]).toEqual(["notes.pdf", "application/pdf", "%PDF-1.7 an invented file"]);
    expect(JSON.stringify([await w.get(), await w.dana.query(api.engagements.linked, { workspaceId: w.workspaceId, engagementId: w.weekly._id, linkId: one.id })])).not.toMatch(/storageId|https?:|kg2/);
  });

  it("gives nothing to anyone else, by any copied id, and keeps note of it without saying what", async () => {
    const w = await world();
    const { id } = await add(w);
    const file = (await w.rows("engagementFiles"))[0];
    for (const [name, work] of [
      ["support", read(w, id, w.rio)],
      ["a stranger", read(w, id, w.sol)],
      ["through the other engagement", read(w, id, w.dana, { engagementId: w.followUp._id })],
      ["through the other workspace", read(w, id, w.dana, { workspaceId: w.elsewhere, engagementId: w.theirs._id })],
      ["by the file's id", read(w, file._id)],
      ["by where it is stored", read(w, file.storageId)],
    ] as const) expect(await message(work), name).toBe(NOT_FOUND);
    await w.t.run((ctx) => ctx.db.patch(w.grants.kim, { revokedAt: NOW }));
    expect(await message(read(w, id, w.kim))).toBe(NOT_FOUND);
    await w.dana.mutation(api.engagements.unlink, { ...w.base(), linkId: id, reason: "Not needed" });
    expect(await message(read(w, id))).toBe(NOT_FOUND);
    const denials = (await w.rows("auditLog")).filter((row) => row.action === "engineeringOs.fileRefused");
    // People who are not in the workspace at all are turned away before there is anything to note.
    expect(denials.length).toBe(5);
    expect(JSON.stringify(denials)).not.toMatch(/notes|pdf|Meridian|Weekly/);
  });

  it("refuses what it is not, what is too big and where it may not go, and leaves nothing behind", async () => {
    const w = await world();
    const bytes = (value: string) => new TextEncoder().encode(value).buffer as ArrayBuffer;
    expect(await message(add(w, { bytes: bytes("<script>alert(1)</script>") }))).toContain("Use a PDF");
    expect(await message(add(w, { type: "text/html", bytes: bytes("<p>hi</p>") }))).toContain("Use a PDF");
    expect(await message(add(w, { bytes: new ArrayBuffer(1_000_001) }))).toContain("up to 1 MB");
    expect(await message(add(w, {}, w.rio))).toBe(NOT_FOUND);
    expect(await message(add(w, { engagementId: w.theirs._id }))).toBe(NOT_FOUND);
    await w.dana.mutation(api.engagements.move, { ...w.base(), expectedRevision: 1, to: "archived", reason: "Done" });
    expect(await add(w)).toMatchObject({ outcome: "refused", reason: "engagement_closed" });
    expect(await stored(w)).toEqual([]);
    expect([safeName("../../etc/pass\nwd.pdf"), safeName("C:\\x\\a<b>.pdf"), looksLike("image/png", new Uint8Array([1, 2]))]).toEqual(["pass_wd.pdf", "a_b_.pdf", false]);
  });
});

describe("whose it is", () => {
  const asks = (w: World, engagementId: string, clientId: string, workspaceId = w.workspaceId): [string, (who: World["dana"]) => Promise<unknown>][] => {
    const at = { workspaceId, engagementId };
    const act = { ...at, operationId: "someone-else-1" };
    const milestoneId = "x";
    return [
      ["list", (who) => who.query(api.engagements.list, { workspaceId, clientId })],
      ["get", (who) => who.query(api.engagements.get, at)],
      ["linked", (who) => who.query(api.engagements.linked, { ...at, linkId: "x" })],
      ["timeline", (who) => who.query(api.engagements.timeline, { ...at, paginationOpts: allPages })],
      ["preview", (who) => who.query(api.engagements.clientPreview, at)],
      ["export", (who) => who.query(api.engagements.exportOf, { ...at, audience: "internal" })],
      ["candidates", (who) => who.query(api.engagements.candidates, { ...at, kind: "source" })],
      ["create", (who) => who.mutation(api.engagements.create, { workspaceId, operationId: act.operationId, clientId, title: "T", objective: "O", ownerMemberId: "x", nextDecision: "N", targetDate: null })],
      ["update", (who) => who.mutation(api.engagements.update, { ...act, expectedRevision: 1, title: "T", objective: "O", ownerMemberId: "x", nextDecision: "N", targetDate: null, reason: "Mine" })],
      ["move", (who) => who.mutation(api.engagements.move, { ...act, expectedRevision: 1, to: "archived", reason: "Mine" })],
      ["price", (who) => who.mutation(api.engagements.setPricing, { ...act, expectedRevision: 1, priceCents: 1, directCostCents: 1, reason: "Mine" })],
      ["link", (who) => who.mutation(api.engagements.link, { ...act, kind: "source", ref: "note-1", version: 1 })],
      ["unlink", (who) => who.mutation(api.engagements.unlink, { ...act, linkId: "x", reason: "Mine" })],
      ["accept", (who) => who.mutation(api.engagements.acceptMilestone, { ...act, milestoneId, expectedRevision: 1, note: "Mine" })],
      ["ask", (who) => who.mutation(api.engagements.askDisclosure, { ...act, subject: { kind: "outcome" }, words: "Mine" })],
      ["decide", (who) => who.mutation(api.engagements.decideDisclosure, { ...act, disclosureId: "x", digest: "x", to: "approved", reason: "Mine" })],
      ["file", (who) => who.action(api.engagementFiles.add, { ...act, name: "a.pdf", type: "application/pdf", bytes: new ArrayBuffer(4) })],
    ];
  };

  it("support staff, strangers, nobody, and an address from another workspace all get one answer, and change nothing", async () => {
    // Where a deployment asks the team for a second factor, one without it is a stranger too.
    vi.stubEnv("STAFF_SECOND_FACTOR", "required");
    const w = await world();
    const before = await everything(w);
    const noFactor = w.t.withIdentity({ ...person("dana"), secondFactor: false });
    for (const [name, ask] of asks(w, w.weekly._id, w.weekly.clientId)) for (const who of [w.rio, w.sol, noFactor, w.t as never]) expect(await message(ask(who)), name).toBe(NOT_FOUND);
    // The namesake's engagement, through our workspace and through its own.
    for (const workspaceId of [w.workspaceId, w.elsewhere]) for (const [name, ask] of asks(w, w.theirs._id, w.theirs.clientId, workspaceId)) expect(await message(ask(w.dana)), `${name} elsewhere`).toBe(NOT_FOUND);
    expect(await everything(w)).toEqual(before);
    const { clients } = await w.dana.query(api.engagements.clients, { workspaceId: w.workspaceId });
    expect(clients.map((row) => [row.name, row.engagements])).toEqual([["Meridian Advisory (fictional)", 2]]);
  });

  it("someone no longer assigned to the client loses all of it at once, and the client from every list and count", async () => {
    const w = await world();
    const id = await w.member("kim");
    await w.t.run(async (ctx) => {
      for (const row of await ctx.db.query("clientAssignments").collect()) if (row.memberId === id) await ctx.db.delete(row._id);
    });
    for (const [name, ask] of asks(w, w.weekly._id, w.weekly.clientId)) expect(await message(ask(w.kim)), name).toBe(NOT_FOUND);
    expect((await w.kim.query(api.engagements.clients, { workspaceId: w.workspaceId })).clients).toEqual([]);
    // Being the owner by name gives nothing back.
    await w.t.run((ctx) => ctx.db.patch(w.weekly._id, { ownerMemberId: id }));
    expect(await message(w.get(w.weekly._id, w.kim))).toBe(NOT_FOUND);
    expect((await w.get()).owners.map((row) => row.name).sort()).toEqual(["Morgan Lee (fictional)", "dana"]);
  });

  it("a read-only member sees the work without prices or actions, and is refused each one", async () => {
    const w = await world();
    const id = await w.member("kim");
    await w.t.run((ctx) => ctx.db.patch(id, { role: "viewer" }));
    const seen = await w.get(w.weekly._id, w.kim);
    expect(seen).toMatchObject({ operator: false, pricing: null, stages: [], owners: [] });
    expect(seen.links.length).toBe(9);
    expect(JSON.stringify(seen)).not.toMatch(/1000000|250000/);
    for (const [name, ask] of asks(w, w.weekly._id, w.weekly.clientId).slice(7)) expect(await message(ask(w.kim)), name).toMatch(/Not allowed|Not found/);
  });

  it("is off with the switch, all of it", async () => {
    const w = await world();
    vi.stubEnv("ENGINEERING_OS", undefined);
    for (const [name, ask] of asks(w, w.weekly._id, w.weekly.clientId)) expect(await message(ask(w.dana)), name).toBe(NOT_FOUND);
  });

  it("is in nobody's organization download, which is an Owner's and knows nothing of engagements", () => {
    expect(EXPORT_TABLES.map((row) => row.table).filter((name) => /engagement|engineeringOs/.test(name))).toEqual([]);
  });
});
