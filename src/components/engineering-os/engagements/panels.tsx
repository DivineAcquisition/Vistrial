"use client";

import { useAction, useConvex, useMutation, useQueries } from "convex/react";
import Link from "next/link";
import { useMemo, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { SheetDescription, SheetHeader, SheetPanel, SheetTitle } from "@/components/ui/sheet";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { describeError } from "@/lib/errors/user-error";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { DisclosureSubject } from "../../../../convex/lib/engineeringOs/engagements/shapes";
import { DEFAULT_CEILING, MOST_UNITS, MOST_WORDS } from "../director/limits";
import { PlanForm } from "../director/form";
import { usePropose } from "../director/screen";
import { planPath } from "../library/filters";
import { DecisionForm, Problem } from "../library/forms";
import { Gone, newId } from "../library/provider";
import { day, moment } from "../library/words";
import { BlockerForm, DisclosureForm, EngagementForm, FileForm, MilestoneForm, PriceForm } from "./forms";
import type { Panel } from "./view";
import { FLAG, KIND, STALE, STAGE, due, moveWords, why, type Candidate, type Engagement, type LinkDetail, type LinkKind, type Preview } from "./words";

type Receipt = { outcome: "done"; id: string | null } | { outcome: "stale" } | { outcome: "refused"; reason: string };
/** What went wrong in words, or null when it was done. */
export const problemOf = (receipt: Receipt) => (receipt.outcome === "stale" ? STALE : receipt.outcome === "refused" ? why(receipt.reason) : null);

function Head({ title, detail }: { title: string; detail?: string }) {
  return (
    <SheetHeader className="gap-1.5">
      <SheetTitle className="pr-10 leading-tight">{title}</SheetTitle>
      {detail ? <SheetDescription>{detail}</SheetDescription> : null}
    </SheetHeader>
  );
}

/** One question to the server, with a refusal handed back as a value. `query` is a new object each time it is named, so only what is asked decides whether to ask again. */
function useAsk<T>(query: Record<string, unknown>, args: Record<string, unknown>): T | Error | undefined {
  const key = JSON.stringify(args);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return (useQueries(useMemo(() => ({ answer: { query, args } }) as never, [key])) as { answer: T | Error | undefined }).answer;
}

/** Asks for the bytes as the person signed in now, and saves them. There is no address of the file to share. */
function Download({ workspaceId, engagementId, linkId }: { workspaceId: Id<"workspaces">; engagementId: string; linkId: string }) {
  const read = useAction(api.engagementFiles.read);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="grid justify-items-start gap-2">
      <Button
        variant="primary"
        loading={working}
        disabled={working}
        className="pointer-coarse:min-h-11"
        onClick={async () => {
          setWorking(true);
          setProblem(null);
          try {
            const file = await read({ workspaceId, engagementId, linkId });
            save(file.name, new Blob([file.bytes], { type: file.type }));
          } catch (error) {
            setProblem(describeError(error, "It could not be downloaded. Try again.").message);
          } finally {
            setWorking(false);
          }
        }}
      >
        Download
      </Button>
      {problem ? <Problem>{problem}</Problem> : null}
    </div>
  );
}

function save(name: string, blob: Blob) {
  const address = URL.createObjectURL(blob);
  const anchor = Object.assign(document.createElement("a"), { href: address, download: name });
  anchor.click();
  URL.revokeObjectURL(address);
}

export function LinkDetailView({ data, children }: { data: LinkDetail; children?: ReactNode }) {
  return (
    <div className="grid gap-5">
      {data.flag ? <StatusBadge {...FLAG[data.flag]} /> : null}
      <p className="text-sm text-foreground">
        {data.detail}. Recorded {moment(data.recordedAt)}. Linked by {data.by}, {moment(data.at)}.
        {data.mapping ? ` Why it is this client: ${data.mapping}` : ""}
      </p>
      {data.newer ? <p className="text-sm text-foreground">There is a newer version, {data.newer}. This is version {data.version}, as it was linked.</p> : null}
      {data.parts.length ? (
        <dl className="grid gap-3">
          {data.parts.map((part) => (
            <div key={part.id} className="grid gap-0.5">
              <dt className="text-[13px] text-muted-foreground">{part.label}</dt>
              <dd className="text-[15px] break-words text-foreground">{part.text ?? "Not given"}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {data.kind === "lead" ? <p className="text-sm text-muted-foreground">{data.history.length ? `${data.history.length} earlier events are kept with the lead.` : "Nothing is on the lead's own history yet."}</p> : null}
      {children}
    </div>
  );
}

function LinkPanel({ workspaceId, data, id, onUnlink }: { workspaceId: Id<"workspaces">; data: Engagement; id: string; onUnlink: () => void }) {
  const found = useAsk<LinkDetail>(api.engagements.linked, { workspaceId, engagementId: data.id, linkId: id });
  if (found instanceof Error) return <><Head title="Evidence" /><SheetPanel><Gone /></SheetPanel></>;
  if (!found) return <><Head title="Evidence" /><SheetPanel><p role="status" className="text-sm text-muted-foreground">Loading.</p></SheetPanel></>;
  return (
    <>
      <Head title={found.title} detail={`${KIND[found.kind]}. Only your team sees this.`} />
      <SheetPanel>
        <LinkDetailView data={found}>
          <div className="flex flex-wrap items-start gap-2">
            {found.kind === "attachment" ? <Download workspaceId={workspaceId} engagementId={data.id} linkId={id} /> : null}
            {found.plan ? (
              <Button variant="primary" className="pointer-coarse:min-h-11" render={<Link href={planPath(found.plan)} />}>
                Open the brief
              </Button>
            ) : null}
            {data.operator && !data.closed ? (
              <Button variant="ghost" className="pointer-coarse:min-h-11" onClick={onUnlink}>
                Unlink it
              </Button>
            ) : null}
          </div>
        </LinkDetailView>
      </SheetPanel>
    </>
  );
}

const PICKABLE: LinkKind[] = ["callReview", "proposal", "source", "assetVersion", "brief", "lead"];

/** Choose a kind, then a record, then read what will be linked to what. Nothing is chosen for the person. */
export function PickView({ data, kind, rows, onKind, onLink }: { data: Pick<Engagement, "title" | "client" | "owner">; kind: LinkKind | ""; rows: Candidate[] | undefined; onKind: (kind: LinkKind | "") => void; onLink: (row: Candidate, mapping: string | undefined) => Promise<string | null> }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [mapping, setMapping] = useState("");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const keyOf = (row: Candidate) => `${row.ref}@${row.version ?? ""}`;
  const row = rows?.find((item) => keyOf(item) === chosen);
  const asks = row?.stop === "needs_mapping";
  return (
    <div className="grid gap-5">
      <div className="grid gap-1.5">
        <span className="text-sm font-medium text-foreground">What kind of record?</span>
        <Select
          aria-label="What kind of record?"
          value={kind}
          options={[{ value: "", label: "Choose a kind" }, ...PICKABLE.map((value) => ({ value: value as string, label: KIND[value] }))]}
          onChange={(event) => {
            setChosen(null);
            setProblem(null);
            onKind(event.target.value as LinkKind | "");
          }}
        />
      </div>
      {!kind ? null : !rows ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading.
        </p>
      ) : rows.length ? (
        <fieldset className="grid gap-1">
          <legend className="mb-1.5 text-sm font-medium text-foreground">Which one?</legend>
          {rows.map((item) => {
            const open = !item.linked && (item.stop === null || item.stop === "needs_mapping");
            return (
              <label key={keyOf(item)} className={cn("flex min-h-11 items-start gap-3 rounded-lg px-2 py-2 text-sm", open ? "cursor-pointer hover:bg-(--shell-hover,var(--accent))" : "text-muted-foreground")}>
                <input type="radio" name="record" className="mt-1 size-4 accent-(--shell-accent)" disabled={!open} checked={chosen === keyOf(item)} onChange={() => setChosen(keyOf(item))} />
                <span className="grid min-w-0 gap-0.5">
                  <span className="break-words text-foreground">
                    {item.title}
                    {item.version ? `, version ${item.version}` : ""}
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    {item.detail}, {day(item.at)}
                    {item.flag ? `. ${FLAG[item.flag].label}` : ""}
                  </span>
                  {item.linked ? <span className="text-[13px] text-foreground">Already linked here.</span> : item.stop && item.stop !== "needs_mapping" ? <span className="text-[13px] text-foreground">{why(item.stop)}</span> : null}
                </span>
              </label>
            );
          })}
        </fieldset>
      ) : (
        <p className="text-sm text-muted-foreground">There is none for this client.</p>
      )}
      {row ? (
        <div className="grid gap-4 border-t border-border pt-4">
          <dl className="grid gap-1 text-sm">
            {[["Link", row.title], ["To", data.title], ["Client", `${data.client.name}, ${data.client.second}`], ["Owner", data.owner.name]].map(([label, value]) => (
              <div key={label} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-3">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-words text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
          {asks ? (
            <div className="grid gap-1.5">
              <Label htmlFor="mapping">Why is it about this client?</Label>
              <Textarea id="mapping" rows={2} maxLength={500} value={mapping} onChange={(event) => setMapping(event.target.value)} aria-describedby="mapping-note" />
              <p id="mapping-note" className="text-sm text-muted-foreground">
                The record does not say. Your reason is kept with the link.
              </p>
            </div>
          ) : null}
          {problem ? <Problem>{problem}</Problem> : null}
          <Button
            variant="primary"
            className="justify-self-start pointer-coarse:min-h-11"
            loading={working}
            disabled={working}
            onClick={async () => {
              if (asks && mapping.trim().length < 3) return setProblem(why("needs_mapping"));
              setWorking(true);
              setProblem(null);
              setProblem(await onLink(row, asks ? mapping : undefined));
              setWorking(false);
            }}
          >
            Link it
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function PreviewView({ data }: { data: Preview }) {
  return data.lines.length ? (
    <ol className="grid gap-4">
      {data.lines.map((row) => (
        <li key={`${row.title}${row.at}`} className="grid gap-0.5">
          <span className="text-[15px] font-medium break-words text-strong">{row.title}</span>
          <span className="text-[15px] break-words text-foreground">{row.words}</span>
          <span className="text-[13px] text-muted-foreground">{day(row.at)}</span>
        </li>
      ))}
    </ol>
  ) : (
    <p className="text-[15px] text-foreground">They would see nothing. No line is approved.</p>
  );
}

function PreviewPanel({ workspaceId, data }: { workspaceId: Id<"workspaces">; data: Engagement }) {
  const convex = useConvex();
  const [problem, setProblem] = useState<string | null>(null);
  const preview = useAsk<Preview>(api.engagements.clientPreview, { workspaceId, engagementId: data.id });
  const download = async (audience: "client" | "internal") => {
    setProblem(null);
    try {
      const file = await convex.query(api.engagements.exportOf, { workspaceId, engagementId: data.id, audience });
      save(file.name, new Blob([file.text], { type: "text/markdown" }));
    } catch (error) {
      setProblem(describeError(error, "It could not be made. Try again.").message);
    }
  };
  return (
    <>
      <Head title={`What ${data.client.name} would see`} detail="A preview for your team. Nothing has been shared, and the client has no way in." />
      <SheetPanel>
        <div className="grid gap-6">
          {preview instanceof Error ? <Gone /> : preview ? <PreviewView data={preview} /> : <p role="status" className="text-sm text-muted-foreground">Loading.</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="pointer-coarse:min-h-11" onClick={() => void download("client")}>
              Download the client&apos;s version
            </Button>
            <Button variant="ghost" className="pointer-coarse:min-h-11" onClick={() => void download("internal")}>
              Download the internal summary
            </Button>
          </div>
          {problem ? <Problem>{problem}</Problem> : null}
        </div>
      </SheetPanel>
    </>
  );
}

/** Whatever the side panel was asked to hold. Closing it is the only thing that follows a decision: the page behind is already up to date. */
export function PanelBody({ workspaceId, data, panel, onClose, onPanel }: { workspaceId: Id<"workspaces">; data: Engagement; panel: Panel; onClose: () => void; onPanel: (panel: Panel) => void }) {
  // One id for one decision, so pressing twice or a lost connection never does it twice. A decision that was turned down needs a new one.
  const operation = useRef(newId());
  const at = () => ({ workspaceId, operationId: operation.current, engagementId: data.id });
  const settle = async (work: Promise<Receipt>) => {
    const problem = problemOf(await work);
    if (problem) operation.current = newId();
    else onClose();
    return problem;
  };
  const update = useMutation(api.engagements.update);
  const move = useMutation(api.engagements.move);
  const setPricing = useMutation(api.engagements.setPricing);
  const link = useMutation(api.engagements.link);
  const unlink = useMutation(api.engagements.unlink);
  const saveMilestone = useMutation(api.engagements.saveMilestone);
  const setBlocker = useMutation(api.engagements.setBlocker);
  const review = useMutation(api.engagements.reviewCriterion);
  const accept = useMutation(api.engagements.acceptMilestone);
  const reopen = useMutation(api.engagements.reopenMilestone);
  const ask = useMutation(api.engagements.askDisclosure);
  const decide = useMutation(api.engagements.decideDisclosure);
  const add = useAction(api.engagementFiles.add);
  const propose = usePropose(workspaceId, { engagementId: data.id });
  const [kind, setKind] = useState<LinkKind | "">("");
  const milestone = "id" in panel ? data.milestones.find((row) => row.id === panel.id) : undefined;
  const revision = milestone?.revision ?? 0;

  if (panel.kind === "link") return <LinkPanel workspaceId={workspaceId} data={data} id={panel.id} onUnlink={() => onPanel({ kind: "unlink", id: panel.id })} />;
  if (panel.kind === "preview") return <PreviewPanel workspaceId={workspaceId} data={data} />;
  const made = (title: string, detail: string | undefined, body: ReactNode) => (
    <>
      <Head title={title} detail={detail} />
      <SheetPanel>{body}</SheetPanel>
    </>
  );
  const gone = made("No longer here", undefined, <Gone />);

  if (panel.kind === "edit") return made("Change the details", data.title, <EngagementForm first={{ title: data.title, objective: data.objective, ownerMemberId: data.owner.id, nextDecision: data.nextDecision, targetDate: data.targetDate }} owners={data.owners} onSubmit={(value) => settle(update({ ...at(), expectedRevision: data.revision, ...value }))} />);
  if (panel.kind === "move") return made(moveWords(data.stage, panel.to), `It is in ${STAGE[data.stage].label.toLowerCase()} now. Moving it starts no work and sends nothing.`, <DecisionForm action={moveWords(data.stage, panel.to)} onCancel={onClose} onSubmit={(reason) => settle(move({ ...at(), expectedRevision: data.revision, to: panel.to, reason }))} />);
  if (panel.kind === "price") return made("Approve a price", data.title, <PriceForm onSubmit={(value) => settle(setPricing({ ...at(), expectedRevision: data.revision, ...value }))} />);
  if (panel.kind === "file") return made("Add a file", data.title, <FileForm onSubmit={async (file) => settle(add({ ...at(), name: file.name, type: file.type || "text/plain", bytes: await file.arrayBuffer() }))} />);
  if (panel.kind === "prepare")
    return made("Prepare a discovery call", "Director shows you a plan first. It is a simulation, and it reads only what is linked here.", <PlanForm desk={{ clients: [{ id: data.client.id, name: data.client.name, addedAt: 0, sources: 0 }], ceiling: DEFAULT_CEILING, mostUnits: MOST_UNITS, mostWords: MOST_WORDS }} first={{ clientId: data.client.id, request: "Prepare my discovery call.", ceiling: DEFAULT_CEILING, rehearse: false }} action="Show me the plan" onSubmit={propose} />);
  if (panel.kind === "pick") return made("Link a record", `To ${data.title}, for ${data.client.name}.`, <Picker workspaceId={workspaceId} data={data} kind={kind} onKind={setKind} onLink={(row, mapping) => settle(link({ ...at(), kind: kind as LinkKind, ref: row.ref, ...(row.version === null ? {} : { version: row.version }), ...(mapping ? { mapping } : {}) })).catch((error: unknown) => describeError(error, "It was not linked. Try again.").message)} />);
  if (panel.kind === "unlink") {
    const row = data.links.find((item) => item.id === panel.id);
    return row ? made(`Unlink ${row.title}`, "The record itself is not changed, and the timeline keeps this. Any criterion resting on it has to be reviewed again.", <DecisionForm action="Unlink it" variant="destructive" onCancel={onClose} onSubmit={(reason) => settle(unlink({ ...at(), linkId: panel.id, reason }))} />) : gone;
  }
  if (panel.kind === "ask") {
    const subjects = [
      { value: "outcome", label: "What we agreed to pursue", fixed: false },
      ...data.milestones.map((row) => ({ value: `milestone:${row.id}`, label: `Milestone: ${row.title}`, fixed: false })),
      ...(data.pricing ? [{ value: "price", label: "The price", fixed: true }] : []),
      ...data.links.filter((row) => row.kind === "assetVersion" && row.flag === "approved").map((row) => ({ value: `document:${row.id}`, label: `Document: ${row.title}`, fixed: true })),
    ];
    const subjectOf = (value: string): DisclosureSubject => {
      const [name, id] = value.split(":");
      return name === "milestone" ? { kind: "milestone", id: id as Id<"engagementMilestones"> } : name === "document" ? { kind: "document", id: id as Id<"engagementLinks"> } : { kind: name as "outcome" | "price" };
    };
    return made("Write a line for the client", "It stays inside until someone approves exactly this. Even then, nothing is sent.", <DisclosureForm subjects={subjects} onSubmit={({ subject, words }) => settle(ask({ ...at(), subject: subjectOf(subject), words }))} />);
  }
  if (panel.kind === "disclosure") {
    const row = data.disclosures.find((item) => item.id === panel.id);
    if (!row) return gone;
    const label = { approved: "Approve this line", declined: "Do not approve it", withdrawn: "Withdraw it" }[panel.to];
    return made(label, `About ${row.name}`, <div className="grid gap-5"><blockquote className="border-l-2 border-border pl-4 text-[15px] break-words text-foreground">{row.words}</blockquote><DecisionForm action={label} variant={panel.to === "approved" ? "primary" : "destructive"} seen={row.digest} {...(panel.to === "approved" ? { confirm: "I have read it, and the client may see it" } : {})} onCancel={onClose} onSubmit={(reason) => settle(decide({ ...at(), disclosureId: row.id, digest: row.digest, to: panel.to, reason }))} /></div>);
  }
  if (panel.kind === "milestone") {
    if (panel.id && !milestone) return gone;
    return made(milestone ? `Change ${milestone.title}` : "Add a milestone", data.title, <MilestoneForm first={milestone} owners={data.owners} others={data.milestones.filter((row) => row.id !== panel.id).map((row) => ({ id: row.id, title: row.title }))} links={data.links.filter((row) => row.readable)} onSubmit={(value) => settle(saveMilestone({ ...at(), ...(milestone ? { milestoneId: milestone.id, expectedRevision: revision } : {}), ...value }))} />);
  }
  if (!milestone) return gone;
  const base = () => ({ ...at(), milestoneId: milestone.id });
  if (panel.kind === "blocker") return made("What is in the way?", milestone.title, <BlockerForm owners={data.owners} onSubmit={(value) => settle(setBlocker({ ...base(), expectedRevision: revision, blocker: value, reason: value.reason }))} />);
  if (panel.kind === "clear") return made("It is no longer held up", milestone.title, <DecisionForm action="Clear it" onCancel={onClose} onSubmit={(reason) => settle(setBlocker({ ...base(), expectedRevision: revision, blocker: null, reason }))} />);
  if (panel.kind === "accept") return made(`Accept ${milestone.title}`, "This is your team's decision. It sends nothing to the client.", <DecisionForm action="Accept the milestone" confirm={`I have checked all ${milestone.criteria.length} criteria`} seen={String(revision)} onCancel={onClose} onSubmit={(note) => settle(accept({ ...base(), expectedRevision: revision, note }))} />);
  if (panel.kind === "reopen") return made(`Open ${milestone.title} again`, "Who accepted it, and on what, is kept. Every criterion is reviewed afresh.", <DecisionForm action="Open it again" onCancel={onClose} onSubmit={(reason) => settle(reopen({ ...base(), expectedRevision: revision, reason }))} />);
  if (panel.kind !== "criterion") return gone;
  const item = milestone.criteria.find((row) => row.key === panel.key);
  if (!item) return gone;
  const label = panel.result === "met" ? "It is met" : "It needs work";
  return made(label, milestone.title, <div className="grid gap-5"><p className="text-[15px] text-foreground">{item.condition}</p><div className="grid gap-1 text-sm"><p className="text-muted-foreground">Evidence</p>{item.evidence.length ? <ul className="grid gap-0.5 text-foreground">{item.evidence.map((id) => { const found = data.links.find((row) => row.id === id); return <li key={id}>{found ? `${found.title}${found.version ? `, version ${found.version}` : ""}` : "No longer linked"}</li>; })}</ul> : <p className="text-foreground">None yet.</p>}<p className="pt-1 text-muted-foreground">{milestone.due ? `Due ${due(milestone.due)}` : "No date yet"}</p></div><DecisionForm action={label} variant={panel.result === "met" ? "primary" : "destructive"} seen={item.digest} {...(panel.result === "met" ? { confirm: "I have looked at the evidence" } : {})} onCancel={onClose} onSubmit={(note) => settle(review({ ...base(), key: item.key, digest: item.digest, result: panel.result, note }))} /></div>);
}

function Picker({ workspaceId, data, kind, onKind, onLink }: { workspaceId: Id<"workspaces">; data: Engagement; kind: LinkKind | ""; onKind: (kind: LinkKind | "") => void; onLink: (row: Candidate, mapping: string | undefined) => Promise<string | null> }) {
  const answers = useQueries(useMemo((): Record<string, { query: typeof api.engagements.candidates; args: { workspaceId: Id<"workspaces">; engagementId: string; kind: LinkKind } }> => (kind ? { rows: { query: api.engagements.candidates, args: { workspaceId, engagementId: data.id, kind } } } : {}), [workspaceId, data.id, kind]));
  if (answers.rows instanceof Error) return <Gone />;
  return <PickView data={data} kind={kind} rows={answers.rows as Candidate[] | undefined} onKind={onKind} onLink={onLink} />;
}
