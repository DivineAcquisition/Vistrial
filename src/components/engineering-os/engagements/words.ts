import type { FunctionReturnType } from "convex/server";

import type { StatusIcon } from "@/components/ui/status-badge";
import type { Tone } from "@/components/ui/tone";
import { ENGAGEMENTS_PATH } from "@/lib/shell/navigation";
import type { api } from "../../../../convex/_generated/api";
import type { LinkKind, Stage } from "../../../../convex/lib/engineeringOs/engagements/shapes";

export type Clients = FunctionReturnType<typeof api.engagements.clients>;
export type ClientList = FunctionReturnType<typeof api.engagements.list>;
export type Engagement = FunctionReturnType<typeof api.engagements.get>;
export type LinkRow = Engagement["links"][number];
export type Milestone = Engagement["milestones"][number];
export type Criterion = Milestone["criteria"][number];
export type Disclosure = Engagement["disclosures"][number];
export type LinkDetail = FunctionReturnType<typeof api.engagements.linked>;
export type Candidate = FunctionReturnType<typeof api.engagements.candidates>[number];
export type Preview = FunctionReturnType<typeof api.engagements.clientPreview>;
export type EventRow = FunctionReturnType<typeof api.engagements.timeline>["page"][number];
export type { LinkKind, Stage };

export const VIEWS = ["overview", "evidence", "delivery", "timeline"] as const;
export type View = (typeof VIEWS)[number];
export const VIEW: Record<View, string> = { overview: "Overview", evidence: "Evidence", delivery: "Delivery", timeline: "Timeline" };
export const readView = (value: string | null): View => ((VIEWS as readonly string[]).includes(value ?? "") ? (value as View) : "overview");

export const clientPath = (clientId: string) => `${ENGAGEMENTS_PATH}?client=${encodeURIComponent(clientId)}`;
export const engagementPath = (id: string, view: View = "overview") => `${ENGAGEMENTS_PATH}/${id}${view === "overview" ? "" : `?view=${view}`}`;

type Badge = { label: string; tone: Tone; icon: StatusIcon };
export const STAGE: Record<Stage, Badge> = {
  discovery: { label: "Discovery", tone: "neutral", icon: "idle" },
  scoping: { label: "Scoping", tone: "neutral", icon: "idle" },
  delivery: { label: "Delivery", tone: "brand", icon: "live" },
  completed: { label: "Completed", tone: "good", icon: "done" },
  archived: { label: "Archived", tone: "neutral", icon: "stopped" },
};
export const moveWords = (from: Stage, to: Stage) => (from === "archived" ? "Restore it" : to === "archived" ? "Archive it" : `Move to ${STAGE[to].label.toLowerCase()}`);

export const KIND: Record<LinkKind, string> = { lead: "Lead", callReview: "Call review", proposal: "Proposal", brief: "Director's brief", assetVersion: "Approved document", source: "Notes, reports and decisions", attachment: "Attachment" };
/** How evidence is grouped on the page. */
export const GROUPS: readonly { title: string; kinds: readonly LinkKind[] }[] = [
  { title: "Sales records", kinds: ["lead", "callReview", "proposal"] },
  { title: "Director's brief", kinds: ["brief"] },
  { title: "Notes, reports and decisions", kinds: ["source"] },
  { title: "Documents and files", kinds: ["assetVersion", "attachment"] },
];

export const FLAG: Record<NonNullable<LinkRow["flag"]>, Badge> = {
  missingDate: { label: "No deadline", tone: "warning", icon: "failed" },
  denied: { label: "Denied", tone: "critical", icon: "stopped" },
  accepted: { label: "Accepted by the client", tone: "good", icon: "done" },
  approved: { label: "Approved inside the team", tone: "neutral", icon: "done" },
};
export const CRITERION: Record<Criterion["state"], Badge> = {
  waiting: { label: "To review", tone: "neutral", icon: "waiting" },
  met: { label: "Met", tone: "good", icon: "done" },
  rejected: { label: "Needs work", tone: "warning", icon: "failed" },
  stale: { label: "Review again", tone: "warning", icon: "failed" },
};
export const DISCLOSURE: Record<Disclosure["state"], Badge> = {
  waiting: { label: "Waiting for approval", tone: "neutral", icon: "waiting" },
  approved: { label: "Client can see", tone: "good", icon: "done" },
  outOfDate: { label: "Changed. Hidden again", tone: "warning", icon: "failed" },
  declined: { label: "Not approved", tone: "neutral", icon: "stopped" },
  withdrawn: { label: "Withdrawn", tone: "neutral", icon: "stopped" },
};
export const TOPIC: Record<EventRow["topic"], string> = { engagement: "The engagement", evidence: "Evidence", delivery: "Delivery", client: "For the client" };

const REASON: Record<string, string> = {
  not_found: "That record is not here, or is not yours to link.",
  organization_only: "That is your organization's own work, not this client's. It cannot be linked to them.",
  another_client: "That belongs to another client.",
  needs_mapping: "It does not say which client it is about. Say why it is this one.",
  linked_elsewhere: "It is already linked to another engagement.",
  review_not_linked: "Link the call review it was written from first.",
  not_approved: "Only the approved version of a document can be linked.",
  not_finished: "It is not finished yet.",
  made_for_another: "Director made it for another engagement.",
  proposal_rests_on_it: "A linked proposal was written from it. Unlink that first.",
  owner_not_allowed: "That person may not see this client, so they cannot own it.",
  title_taken: "This client already has an engagement with that title.",
  nothing_changed: "Nothing was changed.",
  engagement_closed: "This engagement is closed. Open it again to change it.",
  client_archived: "The client is archived, so nothing here can be changed.",
  not_a_step: "It cannot go there from where it is.",
  no_accepted_proposal: "The client has not accepted a linked proposal. Approving a price inside the team is not that.",
  milestones_open: "Every milestone has to be accepted first.",
  already_accepted: "The milestone is already accepted. Open it again to change it.",
  not_accepted: "The milestone is not accepted.",
  milestone_blocked: "Something is still holding it up.",
  waits_for_another: "It waits for another milestone.",
  criteria_open: "Not every required criterion has been met.",
  no_evidence: "It has no evidence yet.",
  evidence_gone: "Some of its evidence is no longer linked or readable.",
  evidence_changed: "Some of its evidence has a newer version. Link that one first.",
  evidence_denied: "A manager said no in its evidence, and that stands.",
  evidence_not_linked: "Choose evidence that is linked to this engagement.",
  criteria_count: "Give it from 1 to 12 criteria.",
  bad_dependency: "A milestone cannot wait for itself.",
  not_for_clients: "This may never be shown to a client.",
  already_decided: "Someone has already decided this.",
};
export const why = (code: string) => REASON[code] ?? "A check stopped it.";
export const STALE = "This changed since you looked. Read it again, then decide.";

/** A plain day, without a time zone moving it. */
export const due = (value: string | null) => (value === null ? "No date yet" : new Date(`${value}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }));
export const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;

export type NextTask = { label: string; detail: string; to: View };
/** The one thing to do next, from what is there. Null when there is nothing a person here may do. */
export function nextTask(data: Engagement): NextTask | null {
  if (!data.operator || data.closed) return null;
  if (!data.links.length) return { label: "Link evidence", detail: "Nothing is linked yet.", to: "evidence" };
  const open = data.milestones.find((row) => row.status === "open");
  if (!data.milestones.length) return { label: "Add a milestone", detail: "Nothing says yet what will be handed over.", to: "delivery" };
  if (!open) return { label: "Look at delivery", detail: "Every milestone is accepted.", to: "delivery" };
  if (open.blocker) return { label: "See what is holding it up", detail: `${open.title} waits for ${open.blocker.owner.name}.`, to: "delivery" };
  if (!open.stops.length) return { label: `Accept “${open.title}”`, detail: "Every required criterion is met.", to: "delivery" };
  return { label: "Review the criteria", detail: `${open.title} has criteria to judge.`, to: "delivery" };
}
