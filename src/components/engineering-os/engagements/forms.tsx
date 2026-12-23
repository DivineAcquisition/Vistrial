"use client";

import { useId, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { describeError } from "@/lib/errors/user-error";
import { Problem } from "../library/forms";
import type { LinkRow, Milestone } from "./words";

export type Person = { id: string; name: string };
/** Returns what was wrong, or null when it was done. */
export type Submit<T> = (value: T) => Promise<string | null>;

function Text({ label, value, onChange, long, most, note, type = "text" }: { label: string; value: string; onChange: (value: string) => void; long?: boolean; most?: number; note?: string; type?: string }) {
  const id = useId();
  const shared = { id, value, "aria-describedby": note ? `${id}-note` : undefined };
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {long ? <Textarea {...shared} rows={2} maxLength={most} onChange={(event) => onChange(event.target.value)} /> : <Input {...shared} type={type} maxLength={most} onChange={(event) => onChange(event.target.value)} />}
      {note ? (
        <p id={`${id}-note`} className="text-sm text-muted-foreground">
          {note}
        </p>
      ) : null}
    </div>
  );
}

function Pick({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <Select aria-label={label} value={value} options={options} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}
const people = (owners: Person[]) => [{ value: "", label: "Choose a person" }, ...owners.map((row) => ({ value: row.id, label: row.name }))];

/** A form's frame: one press at a time, what went wrong said once, and nothing lost when it does. */
function Frame({ action, missing, onSubmit, children }: { action: string; /** What still has to be filled in, or null. */ missing: () => string | null; onSubmit: () => Promise<string | null>; children: ReactNode }) {
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (working) return;
        const first = missing();
        if (first) return setProblem(first);
        setWorking(true);
        setProblem(null);
        try {
          setProblem(await onSubmit());
        } catch (error) {
          setProblem(describeError(error, "That was not saved. Try again.").message);
        } finally {
          setWorking(false);
        }
      }}
    >
      {children}
      {problem ? <Problem>{problem}</Problem> : null}
      <Button type="submit" variant="primary" loading={working} disabled={working} className="justify-self-start pointer-coarse:min-h-11">
        {action}
      </Button>
    </form>
  );
}

export type EngagementFields = { title: string; objective: string; ownerMemberId: string; nextDecision: string; targetDate: string | null; reason: string };
export function EngagementForm({ first, owners, onSubmit }: { first?: Omit<EngagementFields, "reason">; owners: Person[]; onSubmit: Submit<EngagementFields> }) {
  const [value, setValue] = useState<EngagementFields>({ title: "", objective: "", ownerMemberId: "", nextDecision: "", targetDate: null, ...first, reason: "" });
  const set = (next: Partial<EngagementFields>) => setValue((now) => ({ ...now, ...next }));
  return (
    <Frame action={first ? "Save the changes" : "Create the engagement"} missing={() => (!value.title.trim() ? "Give it a title." : !value.objective.trim() ? "Say what you agreed to pursue." : !value.ownerMemberId ? "Choose who owns it." : !value.nextDecision.trim() ? "Say what has to be decided next." : first && value.reason.trim().length < 3 ? "Say why it changes." : null)} onSubmit={() => onSubmit(value)}>
      <Text label="Title" value={value.title} most={80} onChange={(title) => set({ title })} />
      <Text label="What did you agree to pursue?" long most={500} value={value.objective} onChange={(objective) => set({ objective })} />
      <Pick label="Owner" value={value.ownerMemberId} options={people(owners)} onChange={(ownerMemberId) => set({ ownerMemberId })} />
      <Text label="What has to be decided next?" long most={500} value={value.nextDecision} onChange={(nextDecision) => set({ nextDecision })} />
      <Text label="Target date, if there is one" type="date" value={value.targetDate ?? ""} onChange={(date) => set({ targetDate: date || null })} />
      {first ? <Text label="Why is it changing?" long most={500} value={value.reason} onChange={(reason) => set({ reason })} note="Kept in the timeline, with your name." /> : null}
    </Frame>
  );
}

export type MilestoneFields = { title: string; deliverable: string; ownerMemberId: string; due: string | null; dependsOn: string[]; criteria: { key?: string; condition: string; required: boolean; evidence: string[] }[]; reason: string };
export function MilestoneForm({ first, owners, others, links, onSubmit }: { first?: Milestone; owners: Person[]; others: { id: string; title: string }[]; links: LinkRow[]; onSubmit: Submit<MilestoneFields> }) {
  const [value, setValue] = useState<MilestoneFields>({
    title: first?.title ?? "",
    deliverable: first?.deliverable ?? "",
    ownerMemberId: first?.owner.id ?? "",
    due: first?.due ?? null,
    dependsOn: first?.dependsOn.map((row) => row.id) ?? [],
    criteria: first?.criteria.map((row) => ({ key: row.key, condition: row.condition, required: row.required, evidence: row.evidence.filter((id) => links.some((link) => link.id === id)) })) ?? [{ condition: "", required: true, evidence: [] }],
    reason: "",
  });
  const set = (next: Partial<MilestoneFields>) => setValue((now) => ({ ...now, ...next }));
  const change = (index: number, next: Partial<MilestoneFields["criteria"][number]>) => set({ criteria: value.criteria.map((row, at) => (at === index ? { ...row, ...next } : row)) });
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((item) => item !== id));
  return (
    <Frame action={first ? "Save the changes" : "Add the milestone"} missing={() => (!value.title.trim() ? "Give the milestone a title." : !value.deliverable.trim() ? "Say what is handed over." : !value.ownerMemberId ? "Choose who owns it." : value.criteria.some((row) => !row.condition.trim()) ? "Say what a person can check, for each criterion." : value.reason.trim().length < 3 ? "Say why, in a few words." : null)} onSubmit={() => onSubmit(value)}>
      <Text label="Milestone" value={value.title} most={80} onChange={(title) => set({ title })} />
      <Text label="What is handed over?" long most={500} value={value.deliverable} onChange={(deliverable) => set({ deliverable })} />
      <Pick label="Owner" value={value.ownerMemberId} options={people(owners)} onChange={(ownerMemberId) => set({ ownerMemberId })} />
      <Text label="Due, if a date is known" type="date" value={value.due ?? ""} onChange={(date) => set({ due: date || null })} />
      {others.length ? (
        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-sm font-medium text-foreground">Waits for</legend>
          {others.map((row) => (
            <ChoiceRow key={row.id} control={<Checkbox checked={value.dependsOn.includes(row.id)} onCheckedChange={(on) => set({ dependsOn: toggle(value.dependsOn, row.id, on === true) })} />} label={row.title} />
          ))}
        </fieldset>
      ) : null}
      {value.criteria.map((row, index) => (
        <fieldset key={row.key ?? index} className="grid gap-3 border-t border-border pt-4">
          <legend className="sr-only">Criterion {index + 1}</legend>
          <Text label={`Criterion ${index + 1}: what can a person check?`} long most={500} value={row.condition} onChange={(condition) => change(index, { condition })} />
          <ChoiceRow control={<Checkbox checked={row.required} onCheckedChange={(on) => change(index, { required: on === true })} />} label="It has to be met before the milestone is accepted" />
          {links.length ? (
            <details className="group">
              <summary className="cursor-pointer rounded-sm text-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">Evidence ({row.evidence.length} chosen)</summary>
              <div className="grid gap-2 pt-3">
                {links.map((link) => (
                  <ChoiceRow key={link.id} control={<Checkbox checked={row.evidence.includes(link.id)} onCheckedChange={(on) => change(index, { evidence: toggle(row.evidence, link.id, on === true) })} />} label={`${link.title}${link.version ? `, version ${link.version}` : ""}`} />
                ))}
              </div>
            </details>
          ) : (
            <p className="text-sm text-muted-foreground">Link evidence to the engagement first, then choose it here.</p>
          )}
          {value.criteria.length > 1 ? (
            <Button size="sm" variant="ghost" className="justify-self-start" aria-label={`Remove criterion ${index + 1}`} onClick={() => set({ criteria: value.criteria.filter((_, at) => at !== index) })}>
              Remove
            </Button>
          ) : null}
        </fieldset>
      ))}
      {value.criteria.length < 12 ? (
        <Button size="sm" variant="outline" className="justify-self-start" onClick={() => set({ criteria: [...value.criteria, { condition: "", required: true, evidence: [] }] })}>
          Add a criterion
        </Button>
      ) : null}
      <Text label="Why?" long most={500} value={value.reason} onChange={(reason) => set({ reason })} note="Kept in the timeline, with your name." />
    </Frame>
  );
}

export function BlockerForm({ owners, onSubmit }: { owners: Person[]; onSubmit: Submit<{ reason: string; ownerMemberId: string }> }) {
  const [reason, setReason] = useState("");
  const [ownerMemberId, setOwner] = useState("");
  return (
    <Frame action="Mark it as held up" missing={() => (!reason.trim() ? "Say what is in the way." : !ownerMemberId ? "Choose who can clear it." : null)} onSubmit={() => onSubmit({ reason: reason.trim(), ownerMemberId })}>
      <Text label="What is in the way?" long most={500} value={reason} onChange={setReason} />
      <Pick label="Who can clear it?" value={ownerMemberId} options={people(owners)} onChange={setOwner} />
    </Frame>
  );
}

/** What the client would read. For a price or a document the server writes it, so there is nothing to type. */
export function DisclosureForm({ subjects, onSubmit }: { subjects: { value: string; label: string; fixed: boolean }[]; onSubmit: Submit<{ subject: string; words: string }> }) {
  const [subject, setSubject] = useState("");
  const [words, setWords] = useState("");
  const chosen = subjects.find((row) => row.value === subject);
  return (
    <Frame action="Ask for approval" missing={() => (!chosen ? "Choose what it is about." : !chosen.fixed && !words.trim() ? "Write what the client would read." : null)} onSubmit={() => onSubmit({ subject, words: words.trim() })}>
      <Pick label="What is it about?" value={subject} options={[{ value: "", label: "Choose one" }, ...subjects.map(({ value, label }) => ({ value, label }))]} onChange={setSubject} />
      {chosen?.fixed ? <p className="text-sm text-foreground">Vistrial writes this one, so it shows only the amount or the version.</p> : <Text label="What would the client read?" long most={500} value={words} onChange={setWords} note="Leave out costs, names of your team and anything said in private." />}
    </Frame>
  );
}

const cents = (value: string) => (/^\d{1,8}(\.\d{1,2})?$/.test(value.trim()) ? Math.round(Number(value) * 100) : null);
export function PriceForm({ onSubmit }: { onSubmit: Submit<{ priceCents: number; directCostCents: number; reason: string }> }) {
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [reason, setReason] = useState("");
  return (
    <Frame action="Approve this price" missing={() => (cents(price) === null || cents(cost) === null ? "Give both amounts in dollars, such as 10000 or 10000.50." : reason.trim().length < 3 ? "Say why, in a few words." : null)} onSubmit={() => onSubmit({ priceCents: cents(price)!, directCostCents: cents(cost)!, reason })}>
      <Text label="Price, in dollars" value={price} onChange={setPrice} most={12} />
      <Text label="Direct costs, in dollars" value={cost} onChange={setCost} most={12} note="Only your team ever sees this." />
      <Text label="Why?" long most={500} value={reason} onChange={setReason} note="This approves it inside the team. The client has not accepted anything." />
    </Frame>
  );
}

export function FileForm({ onSubmit }: { onSubmit: Submit<File> }) {
  const [file, setFile] = useState<File | null>(null);
  const id = useId();
  return (
    <Frame action="Add the file" missing={() => (!file ? "Choose a file." : file.size > 1_000_000 ? "A file can be up to 1 MB." : null)} onSubmit={() => onSubmit(file!)}>
      <div className="grid gap-1.5">
        <Label htmlFor={id}>File</Label>
        <input id={id} type="file" accept=".pdf,.png,.jpg,.jpeg,.txt,.csv" aria-describedby={`${id}-note`} onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="min-h-11 text-sm text-foreground file:mr-3 file:min-h-9 file:cursor-pointer file:rounded-lg file:border file:border-border file:bg-transparent file:px-3 file:text-sm file:font-medium focus-visible:outline-2 focus-visible:outline-ring" />
        <p id={`${id}-note`} className="text-sm text-muted-foreground">
          PDF, PNG, JPEG, text or CSV, up to 1 MB. It stays inside the team.
        </p>
      </div>
    </Frame>
  );
}
