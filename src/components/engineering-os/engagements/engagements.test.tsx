import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { ClientView, ClientsView } from "./list";
import { PickView, PreviewView } from "./panels";
import { EventList } from "./timeline";
import { EngagementView } from "./view";
import { VIEWS, due, engagementPath, nextTask, readView, why, type Engagement, type View } from "./words";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/os/engagements", useRouter: () => ({ push: () => undefined, replace: () => undefined }), useSearchParams: () => new URLSearchParams() }));

const id = <T extends "engagements" | "clients" | "members" | "engagementLinks" | "engagementMilestones" | "engagementDisclosures">(value: string) => value as Id<T>;
const LONG = "A title that goes on for as long as anyone is allowed to make one, to the end";
const link = (key: string, title: string, flag: Engagement["links"][number]["flag"] = null): Engagement["links"][number] => ({ id: id(key), kind: "source", title, detail: "A report they sent", version: 1, newer: null, flag, readable: true, plan: null, mapping: null, by: "Dana", at: 1 });
const base: Engagement = {
  id: id("e1"),
  client: { id: id("c1"), name: "Meridian Advisory (fictional)", second: "Record abc123", archived: false },
  title: LONG,
  objective: "Each team lead reviews a draft in 1 hour.",
  owner: { id: id("m1"), name: "Dana" },
  stage: "scoping",
  stages: [{ to: "delivery", stop: "no_accepted_proposal" }, { to: "archived", stop: null }],
  nextDecision: "Ask about 1 historical report.",
  targetDate: null,
  revision: 1,
  createdBy: "Dana",
  createdAt: 1,
  operator: true,
  closed: null,
  next: { id: id("s1"), title: "Validate the first draft", due: null, owner: "Dana", blocker: { reason: "The manager said no.", owner: "Morgan", since: 1 } },
  links: [link("l1", "Lead 2's Friday report", "missingDate"), link("l2", "Manager's decision", "denied")],
  milestones: [{ id: id("s1"), title: "Validate the first draft", deliverable: "1 draft for each report.", owner: { id: id("m1"), name: "Dana" }, due: null, status: "open", blocker: { reason: "The manager said no.", owner: { id: id("m2"), name: "Morgan" }, since: 1 }, dependsOn: [], criteria: [{ key: "a", condition: "A manager reviewed each draft.", required: true, evidence: [id("l2")], state: "waiting", stop: "evidence_denied", digest: "d", review: null }], stops: ["milestone_blocked", "evidence_denied", "criteria_open"], acceptances: [], revision: 1 }],
  pricing: { priceCents: 1_000_000, directCostCents: 250_000, by: "Dana", at: 1 },
  disclosures: [{ id: id("d1"), subject: { kind: "price" }, name: "Price", words: "$10,000", state: "waiting", digest: "x", by: "Dana", at: 1 }],
  plans: [],
  owners: [{ id: id("m1"), name: "Dana" }],
};
const reader: Engagement = { ...base, operator: false, pricing: null, stages: [], owners: [] };
const page = (view: View, data = base) => renderToStaticMarkup(<EngagementView data={data} view={view} latest={null} timeline={null} onOpen={() => undefined} />);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const buttons = (html: string) => [...html.matchAll(/<button[^>]*?(disabled="")?[^>]*>(.*?)<\/button>/g)].map((match) => text(match[2]).trim());

describe("an engagement on the page", () => {
  it("keeps the client, the outcome, the owner and the next decision at the top of every view", () => {
    for (const view of VIEWS) {
      const words = text(page(view));
      for (const said of [LONG, "Meridian Advisory (fictional), Record abc123", "Each team lead reviews a draft in 1 hour.", "Dana", "Ask about 1 historical report."]) expect(words, view).toContain(said);
      expect(page(view).match(/aria-current="page"/g), view).toHaveLength(1);
      expect(words, view).not.toMatch(/[a-z]+_[a-z]+|undefined|null|NaN/);
    }
  });

  it("says what holds up the next milestone and who can clear it, and leaves a missing date missing", () => {
    expect(text(page("overview"))).toContain("Validate the first draft . No date yet. Dana owns it. The manager said no. Morgan can clear it.");
    expect(nextTask(base)).toMatchObject({ label: "See what is holding it up", to: "delivery" });
    const delivery = page("delivery");
    expect(buttons(delivery)).not.toEqual(expect.arrayContaining(["It is met"]));
    expect(buttons(delivery)).not.toContain("Accept the milestone");
    expect(text(delivery)).toContain(why("evidence_denied"));
  });

  it("offers the one next thing: evidence, a milestone, a review, then accepting", () => {
    const open = { ...base.milestones[0], blocker: null };
    expect(nextTask({ ...base, links: [] })?.label).toBe("Link evidence");
    expect(nextTask({ ...base, milestones: [] })?.label).toBe("Add a milestone");
    expect(nextTask({ ...base, milestones: [open] })?.label).toBe("Review the criteria");
    expect(nextTask({ ...base, milestones: [{ ...open, stops: [] }] })?.label).toBe("Accept “Validate the first draft”");
    expect([nextTask(reader), nextTask({ ...base, closed: "client_archived" })]).toEqual([null, null]);
  });

  it("shows a reader everything but the price, and no way to change anything", () => {
    for (const view of VIEWS) {
      expect(text(page(view, reader)), view).not.toMatch(/2,500|Direct costs/);
      expect(buttons(page(view, reader)).filter((name) => /Change|Approve|Link a|Add|Archive|Move|met|work|Write/.test(name)), view).toEqual([]);
    }
    expect(text(page("overview"))).toContain("Direct costs $2,500");
  });

  it("is still a page when it is closed, empty, or its evidence is gone", () => {
    expect(text(page("overview", { ...base, closed: "engagement_closed" }))).toContain(why("engagement_closed"));
    expect(text(page("evidence", { ...base, links: [], disclosures: [] }))).toContain("Nothing is linked yet.");
    const gone = { ...base.links[0], readable: false, title: "No longer available", detail: "The record is gone, or you may not see it.", flag: null };
    expect(buttons(page("evidence", { ...base, links: [gone] }))).not.toContain("No longer available");
  });
});

describe("choosing", () => {
  it("tells two clients of one name apart, and leads to each", () => {
    const client = { name: "Meridian Advisory", archived: false, engagements: 2 };
    const html = renderToStaticMarkup(<ClientsView data={{ operator: true, clients: [{ ...client, id: id("c1"), second: "meridian.example" }, { ...client, id: id("c2"), second: "Record 9f2c11", archived: true }] }} />);
    for (const said of ["meridian.example", "Record 9f2c11", "client=c1", "client=c2", "Archived client"]) expect(html).toContain(said);
  });

  it("shows each engagement's owner, date, blocker and next decision, and hides Create from a reader", () => {
    const data = { client: base.client, operator: true, mayCreate: true, owners: [], engagements: [{ id: base.id, title: base.title, stage: base.stage, owner: "Dana", nextDecision: base.nextDecision, targetDate: null, next: base.next }] };
    const draw = (more: object) => renderToStaticMarkup(<ClientView data={{ ...data, ...more }} archived={false} onArchived={() => undefined} onCreate={() => undefined} />);
    expect(text(draw({}))).toMatch(/Create engagement.*Dana owns it\. Next: Validate the first draft, no date yet\. Held up: The manager said no\. Morgan can clear it\. Next decision: Ask about/);
    expect(draw({ mayCreate: false })).not.toContain("Create engagement");
  });

  it("picks no record for anyone, and says why one cannot be linked", () => {
    const row = { ref: "r", version: null, title: "Call review: Ana", detail: "Finished", at: 1, flag: null, linked: false, stop: null };
    const html = renderToStaticMarkup(<PickView data={base} kind="callReview" rows={[row, { ...row, ref: "s", stop: "linked_elsewhere" }]} onKind={() => undefined} onLink={async () => null} />);
    expect(html).not.toContain('checked=""');
    expect(html).not.toContain("Link it");
    expect(text(html)).toContain(why("linked_elsewhere"));
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(html.match(/disabled=""/g)).toHaveLength(1);
  });

  it("previews only the lines it was sent, and says when there are none", () => {
    expect(text(renderToStaticMarkup(<PreviewView data={{ client: "M", lines: [] }} />))).toContain("They would see nothing.");
    expect(text(renderToStaticMarkup(<PreviewView data={{ client: "M", lines: [{ title: "Price", words: "$10,000", at: 1 }] }} />))).toMatch(/Price \$10,000/);
  });

  it("reads an address it does not know as the overview, and a day as that day anywhere", () => {
    expect([readView("delivery"), readView("nonsense"), readView(null)]).toEqual(["delivery", "overview", "overview"]);
    expect(engagementPath("e1", "timeline")).toBe("/admin/os/engagements/e1?view=timeline");
    expect([due("2027-01-15"), due(null)]).toEqual(["Jan 15, 2027", "No date yet"]);
    expect(text(renderToStaticMarkup(<EventList rows={[{ id: "x" as never, at: 1, by: "Dana", summary: "It moved.", reason: "Because", topic: "engagement", audience: "internal", revision: 2, ref: null }]} />))).toContain("Dana, ");
  });
});
