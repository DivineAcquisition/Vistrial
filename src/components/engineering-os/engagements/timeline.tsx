"use client";

import { usePaginatedQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceRow } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { moment } from "../library/words";
import { TOPIC, engagementPath, type EventRow } from "./words";

const PAGE = 20;
const TOPICS = Object.keys(TOPIC) as EventRow["topic"][];

export function EventList({ rows }: { rows: EventRow[] }) {
  return (
    <ol className="divide-y divide-border border-y border-border">
      {rows.map((row) => (
        <li key={row.id} className="grid gap-0.5 py-3 text-sm">
          <span className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <span className="min-w-0 flex-1 break-words text-foreground">{row.summary}</span>
            {row.audience === "client" ? <StatusBadge label="Changes what the client can see" tone="neutral" icon="live" /> : null}
          </span>
          <span className="text-[13px] break-words text-muted-foreground">
            {row.by}, {moment(row.at)}. {TOPIC[row.topic]}
            {row.revision ? `, change ${row.revision}` : ""}. {row.reason}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What is narrowed is in the address, so Back, a link and a refresh keep it. The server narrows before it cuts pages. */
export function Timeline({ workspaceId, engagementId }: { workspaceId: Id<"workspaces">; engagementId: string }) {
  const router = useRouter();
  const query = useSearchParams();
  const asked = query.get("topic");
  const topic = TOPICS.find((row) => row === asked);
  const clientOnly = query.get("shown") === "client";
  const { results, status, loadMore } = usePaginatedQuery(api.engagements.timeline, { workspaceId, engagementId, ...(topic ? { topic } : {}), ...(clientOnly ? { clientOnly } : {}) }, { initialNumItems: PAGE });
  const go = (next: { topic?: string; clientOnly: boolean }) => router.replace(`${engagementPath(engagementId, "timeline")}${next.topic ? `&topic=${next.topic}` : ""}${next.clientOnly ? "&shown=client" : ""}`, { scroll: false });
  return (
    <section className="grid max-w-3xl gap-4">
      <h2 className="text-lg font-semibold text-strong">Timeline</h2>
      <p className="text-sm text-muted-foreground">This is your team&apos;s own record. The client never sees it.</p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <span className="w-52">
          <Select aria-label="What about" density="compact" value={topic ?? ""} options={[{ value: "", label: "Everything" }, ...TOPICS.map((value) => ({ value, label: TOPIC[value] }))]} onChange={(event) => go({ topic: event.target.value, clientOnly })} />
        </span>
        <ChoiceRow control={<Checkbox checked={clientOnly} onCheckedChange={(on) => go({ topic, clientOnly: on === true })} />} label="Only what changed for the client" />
      </div>
      {status === "LoadingFirstPage" ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading.
        </p>
      ) : results.length ? (
        <EventList rows={results} />
      ) : (
        <p className="text-sm text-muted-foreground">{topic || clientOnly ? "Nothing matches." : "Nothing has happened yet."}</p>
      )}
      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <Button variant="outline" className="justify-self-start pointer-coarse:min-h-11" loading={status === "LoadingMore"} disabled={status === "LoadingMore"} onClick={() => loadMore(PAGE)}>
          Show earlier
        </Button>
      ) : null}
    </section>
  );
}

export function Latest({ workspaceId, engagementId }: { workspaceId: Id<"workspaces">; engagementId: string }) {
  const { results, status } = usePaginatedQuery(api.engagements.timeline, { workspaceId, engagementId }, { initialNumItems: 1 });
  if (status === "LoadingFirstPage") return <p className="text-sm text-muted-foreground">Loading.</p>;
  return results.length ? <EventList rows={results.slice(0, 1)} /> : <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>;
}
