/**
 * The two synthetic engagements. Everything here is invented: no person, business, address or figure is real, and
 * nothing was copied from a customer. Change anything in this file and FIXTURE_VERSION goes up with it.
 */
import { v, type Infer } from "convex/values";

import type { Source, SourcePart } from "./director/shapes";

export const FIXTURE_VERSION = 4;

export const FIXTURE_KEYS = ["meridian", "harborline"] as const;
export type FixtureKey = (typeof FIXTURE_KEYS)[number];
export const fixtureKeyValidator = v.union(v.literal("meridian"), v.literal("harborline"));

export const engagementValidator = v.object({
  /** What the client said, in their words. */
  statement: v.string(),
  /** Not known until the client confirms it. */
  sourcePlatform: v.union(v.literal("unknown"), v.literal("confirmed")),
  leads: v.number(),
  hoursNow: v.number(),
  hoursTarget: v.number(),
  rateCents: v.number(),
  weeksPerYear: v.number(),
  reports: v.array(
    v.object({
      key: v.string(),
      title: v.string(),
      status: v.union(v.literal("received"), v.literal("duplicate"), v.literal("missingDeadline"), v.literal("approvalDenied")),
      note: v.string(),
    }),
  ),
});
export type Engagement = Infer<typeof engagementValidator>;

/** `sources` is what Director may read. Only what someone said or sent: nothing in it says what is wrong with it. */
export type Fixture = { key: FixtureKey; workspaceName: string; slug: string; clientName: string; engagement: Engagement; sources: Omit<Source, "revision">[] };

const report = (key: string, title: string, lead: string, due: string | null, body: string): Omit<Source, "revision"> => {
  const parts: SourcePart[] = [
    { id: "lead", label: "Lead", text: lead },
    { id: "period", label: "Period", text: "Friday, December 18" },
    { id: "due", label: "Due", text: due },
    { id: "body", label: "Report", text: body },
  ];
  return { key, kind: "report", title, parts };
};

export const FIXTURES: Record<FixtureKey, Fixture> = {
  meridian: {
    key: "meridian",
    workspaceName: "Engineering OS demo (synthetic)",
    slug: "engineering-os-fixture-meridian",
    clientName: "Meridian Advisory (fictional)",
    engagement: {
      statement:
        "5 leads each spend 5 hours every Friday assembling status reports. We want each lead to spend 1 hour reviewing a draft. Staff time costs $35 per hour. Some dates are missing. No client should receive a report before a manager approves it.",
      sourcePlatform: "unknown",
      leads: 5,
      hoursNow: 5,
      hoursTarget: 1,
      rateCents: 3500,
      weeksPerYear: 52,
      reports: [
        { key: "r1", title: "Lead 1, Friday report", status: "received", note: "Complete." },
        { key: "r2", title: "Lead 1, Friday report (again)", status: "duplicate", note: "The same report arrived twice." },
        { key: "r3", title: "Lead 2, Friday report", status: "missingDeadline", note: "No due date was given. A person has to supply it." },
        { key: "r4", title: "Lead 3, Friday report", status: "approvalDenied", note: "The manager said no, so the client did not receive it." },
      ],
    },
    sources: [
      {
        key: "note-1",
        kind: "note",
        title: "Notes from the first conversation",
        parts: [
          { id: "today", label: "Today", text: "5 leads each spend 5 hours every Friday assembling status reports." },
          { id: "target", label: "What they want", text: "We want each lead to spend 1 hour reviewing a draft." },
          { id: "rate", label: "Staff time", text: "Staff time costs $35 per hour." },
          { id: "dates", label: "Dates", text: "Some dates are missing." },
          { id: "approval", label: "Approval", text: "No client should receive a report before a manager approves it." },
        ],
      },
      report("report-1", "Lead 1's Friday report", "Lead 1", "Monday, December 21", "Two projects on track. One waits for a signature."),
      report("report-2", "Lead 1's second copy", "Lead 1", "Monday, December 21", "Two projects on track. One waits for a signature."),
      report("report-3", "Lead 2's Friday report", "Lead 2", null, "One project on track."),
      report("report-4", "Lead 3's Friday report", "Lead 3", "Monday, December 21", "One project is late. The client has not been told."),
      { key: "decision-1", kind: "decision", title: "Manager's decision on Lead 3's report", parts: [{ id: "decision", label: "Decision", text: "Denied: Lead 3's Friday report was not to go to the client." }] },
      {
        key: "review-1",
        kind: "review",
        title: "What was agreed before",
        parts: [
          { id: "decision", label: "Decision", text: "Approved: Start with the Friday reports, not the monthly ones." },
          { id: "commitment", label: "Open commitment", text: "Send the client the questions before the call." },
        ],
      },
    ],
  },
  harborline: {
    key: "harborline",
    workspaceName: "Engineering OS isolation check (synthetic)",
    slug: "engineering-os-fixture-harborline",
    clientName: "Harborline Studio (fictional)",
    engagement: {
      statement: "3 coordinators each spend 4 hours every Monday copying booking notes. We want 1 hour of checking instead. Staff time costs $40 per hour.",
      sourcePlatform: "unknown",
      leads: 3,
      hoursNow: 4,
      hoursTarget: 1,
      rateCents: 4000,
      weeksPerYear: 50,
      reports: [{ key: "h1", title: "Monday notes", status: "received", note: "Complete." }],
    },
    sources: [{ key: "note-1", kind: "note", title: "Harborline's notes", parts: [{ id: "today", label: "Today", text: "3 leads each spend 4 hours every Monday copying booking notes." }] }],
  },
};

/** The only identity in the second workspace. No sign-in can ever produce it. */
export const HARBORLINE_PERSON = "engineering-os-fixture|harborline";

/** Staff time freed in a year if the target is met. An estimate from the client's own inputs, never a result. */
export function capacityTargetCents(engagement: Pick<Engagement, "leads" | "hoursNow" | "hoursTarget" | "rateCents" | "weeksPerYear">): number {
  return engagement.leads * (engagement.hoursNow - engagement.hoursTarget) * engagement.rateCents * engagement.weeksPerYear;
}
