import Link from "next/link";
import type { MouseEvent, ReactNode, Ref } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { SegmentedControl } from "@/components/ui/tabs";
import { agentPath, shownAgents, shownSkills, skillPath, transferPath, type Filters } from "./filters";
import { HANDLER, READY, STATE, TESTS, TRANSFER, day, list, plural, type AgentRow, type Library, type SkillRow, type State } from "./words";

/** Every state in which there is no list to show. A fault is never drawn as an empty list. */
export function LibraryStatus({ kind, onRetry }: { kind: "loading" | "denied" | "unavailable" | "failed"; onRetry?: () => void }) {
  if (kind === "denied") return <EmptyState kind="permission" title="Not found." detail="There is nothing here for this organization." />;
  if (kind === "unavailable") return <EmptyState kind="error" title="Agents & Skills can't be reached." detail="The development backend is not answering. This page returns on its own when it does." />;
  if (kind === "failed") return <EmptyState kind="error" title="Agents & Skills could not be loaded." detail="Something went wrong on our side. Nothing has been changed." action={<Button onClick={onRetry}>Try again</Button>} />;
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-5" aria-busy>
      <p role="status" className="sr-only">
        Loading.
      </p>
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-10 w-full" />
      {[0, 1, 2, 3, 4].map((key) => (
        <Skeleton key={key} className="h-14 w-full" />
      ))}
    </div>
  );
}

type OpenRow = (event: MouseEvent<HTMLAnchorElement>, item: { kind: "agent" | "skill"; id: string }) => void;

/** One line on a wide screen, a short stack on a narrow one. The whole row is one link, and nothing in it is cut short. */
function Row({ id, href, name, detail, ready, last, badge, onClick }: { id: string; href: string; name: ReactNode; detail: string; ready: string; last: string; badge: ReactNode; onClick?: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  return (
    <li>
      <Link id={id} href={href} onClick={onClick} className="grid gap-x-6 gap-y-1 rounded-lg px-2 py-3 hover:bg-(--shell-hover,var(--accent)) focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring lg:grid-cols-[minmax(0,1fr)_13rem_9.5rem_8.5rem] lg:items-center">
        <span className="flex min-w-0 items-start justify-between gap-3">
          <span className="grid min-w-0">
            <span className="text-[15px] font-medium text-strong">{name}</span>
            <span className="text-sm text-muted-foreground">{detail}</span>
          </span>
          <span className="shrink-0 lg:hidden">{badge}</span>
        </span>
        <span className="text-sm text-foreground max-lg:text-[13px] max-lg:text-muted-foreground">{ready}</span>
        <span className="text-sm text-muted-foreground tabular-nums max-lg:text-[13px]">{last}</span>
        <span className="hidden justify-self-end lg:block">{badge}</span>
      </Link>
    </li>
  );
}

const lastRun = (row: { lastRun: AgentRow["lastRun"] }) => (row.lastRun ? `Ran ${day(row.lastRun.at)}` : "Never run here");
export const rowId = (kind: "agent" | "skill", id: string) => `row-${kind}-${id}`;
const badge = (row: { state: State; reviewPending: boolean }) => (row.reviewPending ? <StatusBadge label="To be reviewed" tone="warning" icon="waiting" /> : <StatusBadge {...STATE[row.state]} />);

function Rows({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-(--shell-line,var(--border))">{children}</ul>;
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="grid gap-1">
      <h2 className="px-2 text-[13px] text-muted-foreground">{title}</h2>
      {note ? <p className="px-2 text-sm text-muted-foreground">{note}</p> : null}
      <Rows>{children}</Rows>
    </section>
  );
}

const GROUPS: [AgentRow["group"], string][] = [
  ["coordination", "Coordination"],
  ["growth", "Growth"],
  ["consulting", "Consulting"],
  ["engineering", "Engineering"],
];
const IN_USE: State[] = ["active", "experimental", "available", "deprecated"];

export function LibraryView({ data, filters, search, onFilters, onSearch, onOpen, headingRef }: { data: Library; filters: Filters; search: string; onFilters: (next: Filters) => void; onSearch: (value: string) => void; onOpen?: OpenRow; headingRef?: Ref<HTMLHeadingElement> }) {
  const agents = shownAgents(data, filters, search);
  const skills = shownSkills(data, filters, search);
  const all: { state: State }[] = filters.view === "agents" ? data.agents : data.skills;
  const count = (state: State) => all.filter((row) => row.state === state).length;
  const found = filters.view === "agents" ? agents.length : skills.length;
  const narrowed = Boolean(search.trim() || filters.group || filters.state);
  const legacy = filters.view === "agents" && !filters.archived && !filters.state && !filters.group ? data.legacy.filter((row) => row.name.toLowerCase().includes(search.trim().toLowerCase())) : [];
  const waiting = data.transfers.filter((row) => row.status === "candidate" || row.status === "passed");
  const past = data.transfers.filter((row) => !waiting.includes(row));
  const agent = (row: AgentRow) => <Row key={row.id} id={rowId("agent", row.id)} href={agentPath(row.id)} name={row.name} detail={row.job} ready={READY[row.readiness]} last={lastRun(row)} badge={badge(row)} onClick={(event) => onOpen?.(event, { kind: "agent", id: row.id })} />;
  const skill = (row: SkillRow) => (
    <Row
      key={row.key}
      id={rowId("skill", row.key)}
      href={skillPath(row.key)}
      name={`${row.name}, version ${row.version}`}
      detail={`Owned by ${row.owner.name}${row.consumers.length ? `. Also used by ${list(row.consumers)}` : ""}${row.tools ? `. Needs ${plural(row.tools, "tool")}` : ""}`}
      ready={`${HANDLER[row.handler]}${row.tests === "failing" ? `. ${TESTS.failing.label}` : ""}`}
      last={lastRun(row)}
      badge={badge(row)}
      onClick={(event) => onOpen?.(event, { kind: "skill", id: row.key })}
    />
  );
  const transfer = (row: Library["transfers"][number]) => <Row key={row.id} id={`row-transfer-${row.id}`} href={transferPath(row.id)} name={`${row.skill}: ${row.source} to ${row.target}`} detail={row.intent === "share" ? "Share this version" : "Transfer ownership"} ready="" last={day(row.at)} badge={<StatusBadge {...TRANSFER[row.status]} />} />;
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6">
      <header className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-strong outline-none">
            Agents & Skills
          </h1>
          <StatusBadge label="Synthetic workspace" tone="warning" icon="idle" />
        </div>
        <p className="max-w-2xl text-[15px] text-muted-foreground">Everything here is invented and stays in this workspace.</p>
      </header>

      {waiting.length ? <Section title="Waiting for a decision">{waiting.map(transfer)}</Section> : null}

      <div className="grid gap-5">
        <div role="group" aria-label="Narrow the list" className="flex flex-wrap items-center gap-2.5">
          <SegmentedControl label="Show" options={[{ value: "agents", label: "Agents" }, { value: "skills", label: "Skills" }]} value={filters.view} onChange={(view) => onFilters({ ...filters, view, group: null, state: null })} />
          <SegmentedControl
            label="Archived or not"
            options={[
              { value: "inUse", label: `In use (${all.length - count("archived")})` },
              { value: "archived", label: `Archived (${count("archived")})` },
            ]}
            value={filters.archived ? "archived" : "inUse"}
            onChange={(value) => onFilters({ ...filters, archived: value === "archived", state: null })}
          />
          {filters.view === "agents" ? <span className="w-[calc(50%-0.3125rem)] sm:w-44"><Select aria-label="Group" density="compact" value={filters.group ?? ""} options={[{ value: "", label: "Every group" }, ...GROUPS.map(([value, label]) => ({ value, label: `${label} (${data.agents.filter((row) => row.group === value && (row.state === "archived") === filters.archived).length})` }))]} onChange={(event) => onFilters({ ...filters, group: (event.target.value || null) as Filters["group"] })} /></span> : null}
          {filters.archived ? null : <span className="w-[calc(50%-0.3125rem)] sm:w-40"><Select aria-label="State" density="compact" value={filters.state ?? ""} options={[{ value: "", label: "Any state" }, ...IN_USE.map((value) => ({ value, label: `${STATE[value].label} (${count(value)})` }))]} onChange={(event) => onFilters({ ...filters, state: (event.target.value || null) as State | null })} /></span>}
          <SearchInput className="w-full sm:ml-auto sm:w-60" aria-label={`Search ${filters.view}`} placeholder={`Search ${filters.view}`} autoComplete="off" value={search} onChange={(event) => onSearch(event.target.value)} />
        </div>
        <p role="status" className="sr-only">
          {plural(found, filters.view === "agents" ? "agent" : "skill")} shown.
        </p>
        {found === 0 && legacy.length === 0 ? (
          <EmptyState
            bare
            kind={narrowed ? "no-results" : "empty"}
            title={narrowed ? "Nothing matches that." : filters.archived ? "Nothing is archived." : "There is nothing here yet."}
            detail={narrowed ? "Try another word, or clear the filters." : "An archived agent or skill is kept here with its history."}
            action={
              narrowed ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    onSearch("");
                    onFilters({ ...filters, group: null, state: null });
                  }}
                >
                  Clear search and filters
                </Button>
              ) : undefined
            }
          />
        ) : filters.view === "agents" ? (
          <>
            {GROUPS.map(([group, label]) => {
              const rows = agents.filter((row) => row.group === group && !row.double);
              return rows.length ? (
                <Section key={group} title={label}>
                  {rows.map(agent)}
                </Section>
              ) : null;
            })}
            {agents.some((row) => row.double) ? (
              <Section title="Test doubles" note="Not agents, and not among the 14. They are here to try sharing a skill with.">
                {agents.filter((row) => row.double).map(agent)}
              </Section>
            ) : null}
            {legacy.length ? (
              <section className="grid gap-1 px-2">
                <h2 className="text-[13px] text-muted-foreground">Also in the product, not among the 14</h2>
                <p className="text-sm text-muted-foreground">
                  {legacy.map((row, index) => (
                    <span key={row.id}>
                      {index ? ", " : ""}
                      <Link href={`/app/agents/${row.id}`} className="text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">
                        {row.name}
                      </Link>
                    </span>
                  ))}
                  . Planned there, and not changed from here.
                </p>
              </section>
            ) : null}
          </>
        ) : (
          <Rows>{skills.map(skill)}</Rows>
        )}
      </div>
      {past.length ? <Section title="Past shares and transfers">{past.map(transfer)}</Section> : null}
    </div>
  );
}
