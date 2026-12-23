import Link from "next/link";
import type { ReactNode, Ref } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { SegmentedControl } from "@/components/ui/tabs";
import { ENGINEERING_OS_PATH } from "../entry";
import { HANDLER, READY, STATE, TESTS, TRANSFER, day, list, plural, type AgentRow, type Library, type SkillRow } from "./words";

export type Shown = "agents" | "skills";
export type Filter = "inUse" | "archived";
type Open = (item: { kind: "agent" | "skill"; id: string } | { kind: "transfer"; id: string }, from: HTMLElement) => void;

export type LibraryState =
  | { kind: "loading" }
  | { kind: "denied" }
  | { kind: "unavailable" }
  | { kind: "ready"; data: Library; shown: Shown; filter: Filter; search: string; onShown: (value: Shown) => void; onFilter: (value: Filter) => void; onSearch: (value: string) => void; onOpen: Open };

function Row({ name, detail, badges, facts, onOpen }: { name: string; detail: string; badges: ReactNode; facts: (string | null)[]; onOpen: (from: HTMLElement) => void }) {
  return (
    <li>
      <button type="button" onClick={(event) => onOpen(event.currentTarget)} className="grid w-full gap-x-6 gap-y-2 rounded-lg px-2 py-3.5 text-left hover:bg-overlay/[0.03] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <span className="grid min-w-0 gap-0.5">
          <span className="text-[15px] font-medium text-strong">{name}</span>
          <span className="text-sm text-muted-foreground">{detail}</span>
          <span className="text-sm text-muted-foreground tabular-nums">{facts.filter(Boolean).join(" · ")}</span>
        </span>
        <span className="flex flex-wrap items-center gap-2 sm:justify-end">{badges}</span>
      </button>
    </li>
  );
}

const lastRun = (row: { lastRun: AgentRow["lastRun"] }) => (row.lastRun ? `Last ran ${day(row.lastRun.at)}` : "Never run here");

function AgentItem({ row, onOpen }: { row: AgentRow; onOpen: Open }) {
  return (
    <Row
      name={row.name}
      detail={row.job}
      badges={
        <>
          {row.reviewPending ? <StatusBadge label="To be reviewed" tone="warning" icon="waiting" /> : null}
          <StatusBadge {...STATE[row.state]} />
        </>
      }
      facts={[READY[row.readiness], `${plural(row.owned, "skill")}${row.shared ? ` and ${row.shared} shared` : ""}`, lastRun(row), row.triggers ? plural(row.triggers, "schedule") : null]}
      onOpen={(from) => onOpen({ kind: "agent", id: row.id }, from)}
    />
  );
}

function SkillItem({ row, onOpen }: { row: SkillRow; onOpen: Open }) {
  return (
    <Row
      name={`${row.name}, version ${row.version}`}
      detail={`Owned by ${row.owner.name}${row.consumers.length ? `. Also used by ${list(row.consumers)}` : ""}`}
      badges={
        <>
          {row.reviewPending ? <StatusBadge label="To be reviewed" tone="warning" icon="waiting" /> : null}
          <StatusBadge {...TESTS[row.tests]} />
          <StatusBadge {...STATE[row.state]} />
        </>
      }
      facts={[HANDLER[row.handler], row.tools ? `Needs ${plural(row.tools, "tool")}` : "Needs no tools", lastRun(row)]}
      onOpen={(from) => onOpen({ kind: "skill", id: row.key }, from)}
    />
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="grid gap-1">
      <h2 className="px-2 text-sm font-medium text-muted-foreground">{title}</h2>
      {note ? <p className="px-2 text-sm text-muted-foreground">{note}</p> : null}
      <ul className="divide-y divide-border">{children}</ul>
    </section>
  );
}

const GROUPS: [AgentRow["group"], string][] = [
  ["coordination", "Coordination"],
  ["growth", "Growth"],
  ["consulting", "Consulting"],
  ["engineering", "Engineering"],
];

/** The two lists and what filters them. Draws only what it is given. */
export function LibraryView({ state, headingRef }: { state: LibraryState; headingRef?: Ref<HTMLHeadingElement> }) {
  if (state.kind === "denied") return <EmptyState kind="permission" title="Not found." detail="There is nothing here for this organization." />;
  if (state.kind === "unavailable") return <EmptyState kind="error" title="Agents & Skills can't be reached." detail="The development backend is not answering. This page returns on its own when it does." />;
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <header className="grid gap-2">
        <Link href={ENGINEERING_OS_PATH} className="justify-self-start rounded text-sm text-muted-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">
          Engineering OS
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-strong outline-none">
            Agents & Skills
          </h1>
          <StatusBadge label="Synthetic workspace" tone="warning" icon="idle" />
        </div>
        <p className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">Everything here is invented and stays in this workspace. Changing it does not change your own organizations.</p>
      </header>
      {state.kind === "loading" ? (
        <Panel className="grid gap-4 p-6" aria-busy>
          <p role="status" className="sr-only">
            Loading agents and skills.
          </p>
          {[0, 1, 2, 3].map((key) => (
            <Skeleton key={key} className="h-14 w-full" />
          ))}
        </Panel>
      ) : (
        <Lists {...state} />
      )}
    </div>
  );
}

function Lists({ data, shown, filter, search, onShown, onFilter, onSearch, onOpen }: Extract<LibraryState, { kind: "ready" }>) {
  const words = search.trim().toLowerCase();
  const inFilter = (row: { state: AgentRow["state"] }) => (row.state === "archived") === (filter === "archived");
  const agents = data.agents.filter((row) => inFilter(row) && `${row.name} ${row.job}`.toLowerCase().includes(words));
  const skills = data.skills.filter((row) => inFilter(row) && `${row.name} ${row.owner.name}`.toLowerCase().includes(words));
  const archived = (shown === "agents" ? data.agents : data.skills).filter((row) => row.state === "archived").length;
  const found = shown === "agents" ? agents.length : skills.length;
  const legacy = shown === "agents" && filter === "inUse" ? data.legacy.filter((row) => row.name.toLowerCase().includes(words)) : [];
  const open = data.transfers.filter((row) => row.status === "candidate" || row.status === "passed");
  const past = data.transfers.filter((row) => !open.includes(row));
  const transferItem = (row: Library["transfers"][number]) => (
    <Row key={row.id} name={`${row.skill}: ${row.source} to ${row.target}`} detail={row.intent === "share" ? "Share this version" : "Transfer ownership"} badges={<StatusBadge {...TRANSFER[row.status]} />} facts={[day(row.at)]} onOpen={(from) => onOpen({ kind: "transfer", id: row.id }, from)} />
  );
  return (
    <>
      {open.length ? (
        <Panel as="section" className="p-3 sm:p-4">
          <Section title="Waiting for a decision">{open.map(transferItem)}</Section>
        </Panel>
      ) : null}
      <Panel as="section" className="grid gap-5 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-3 px-2 pt-1">
          <SegmentedControl label="Show" options={[{ value: "agents", label: "Agents" }, { value: "skills", label: "Skills" }]} value={shown} onChange={onShown} />
          <SegmentedControl label="Filter" options={[{ value: "inUse", label: "In use" }, { value: "archived", label: `Archived (${archived})` }]} value={filter} onChange={onFilter} />
          <SearchInput className="w-full sm:ml-auto sm:w-64" aria-label={`Search ${shown}`} placeholder={`Search ${shown}`} value={search} onChange={(event) => onSearch(event.target.value)} />
        </div>
        <p role="status" className="sr-only">
          {plural(found, shown === "agents" ? "agent" : "skill")} shown.
        </p>
        {found === 0 && legacy.length === 0 ? (
          <EmptyState bare kind={words ? "no-results" : "empty"} title={words ? "Nothing matches that." : "Nothing is archived."} detail={words ? "Try another word, or the other filter." : "An archived agent or skill is kept here with its history."} />
        ) : shown === "agents" ? (
          <>
            {GROUPS.map(([group, label]) => {
              const rows = agents.filter((row) => row.group === group && !row.double);
              return rows.length ? (
                <Section key={group} title={label}>
                  {rows.map((row) => (
                    <AgentItem key={row.id} row={row} onOpen={onOpen} />
                  ))}
                </Section>
              ) : null;
            })}
            {agents.some((row) => row.double) ? (
              <Section title="Test doubles" note="Not agents, and not among the 14. They are here to try sharing a skill with.">
                {agents
                  .filter((row) => row.double)
                  .map((row) => (
                    <AgentItem key={row.id} row={row} onOpen={onOpen} />
                  ))}
              </Section>
            ) : null}
            {legacy.length ? (
              <section className="grid gap-1 px-2 pb-2">
                <h2 className="text-sm font-medium text-muted-foreground">Also in the product, not among the 14</h2>
                <p className="text-sm text-muted-foreground">{list(legacy.map((row) => row.name))}. Planned there, and not changed from here.</p>
              </section>
            ) : null}
          </>
        ) : (
          <ul className="divide-y divide-border">
            {skills.map((row) => (
              <SkillItem key={row.key} row={row} onOpen={onOpen} />
            ))}
          </ul>
        )}
      </Panel>
      {past.length ? (
        <Panel as="section" className="p-3 sm:p-4">
          <Section title="Past shares and transfers">{past.map(transferItem)}</Section>
        </Panel>
      ) : null}
    </>
  );
}
