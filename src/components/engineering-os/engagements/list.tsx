"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { plural } from "../library/words";
import { Canvas } from "../present/parts";
import { STAGE, clientPath, due, engagementPath, type ClientList, type Clients } from "./words";
import { ENGAGEMENTS_PATH } from "@/lib/shell/navigation";

const row = "grid gap-0.5 rounded-lg px-2 py-3 hover:bg-(--shell-hover,var(--accent)) focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring";

/** Every client the person may see. Two of one name each show what tells them apart. */
export function ClientsView({ data }: { data: Clients }) {
  const [search, setSearch] = useState("");
  const shown = data.clients.filter((client) => `${client.name} ${client.second}`.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <Canvas>
      <header className="grid gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-strong">Engagements</h1>
        <p className="text-[15px] text-muted-foreground">Choose a client to see the work you agreed with them.</p>
      </header>
      {data.clients.length > 5 ? <SearchInput aria-label="Search clients" value={search} onChange={(event) => setSearch(event.target.value)} /> : null}
      {shown.length ? (
        <ul className="divide-y divide-border border-y border-border">
          {shown.map((client) => (
            <li key={client.id}>
              <Link href={clientPath(client.id)} className={row}>
                <span className="text-[15px] font-medium break-words text-strong">{client.name}</span>
                <span className="text-sm text-muted-foreground">
                  {client.second}. {plural(client.engagements, "engagement")}
                  {client.archived ? ". Archived client" : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState kind={data.clients.length ? "no-results" : "empty"} title={data.clients.length ? "No client matches." : "There is no client here you can see."} detail={data.clients.length ? "Try another name." : "Someone who manages clients can assign one to you."} />
      )}
    </Canvas>
  );
}

export function ClientView({ data, archived, onArchived, onCreate }: { data: ClientList; archived: boolean; onArchived: (show: boolean) => void; onCreate: () => void }) {
  const away = data.engagements.filter((item) => item.stage === "archived");
  const shown = archived ? away : data.engagements.filter((item) => item.stage !== "archived");
  return (
    <Canvas>
      <div className="grid gap-3">
        <Link href={ENGAGEMENTS_PATH} className="justify-self-start rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
          All clients
        </Link>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1">
            <h1 className="text-2xl font-semibold tracking-tight break-words text-strong">{data.client.name}</h1>
            <p className="text-sm text-muted-foreground">
              {data.client.second}
              {data.client.archived ? ". This client is archived, so nothing here can be changed." : ""}
            </p>
          </div>
          {data.mayCreate ? (
            <Button variant="primary" className="pointer-coarse:min-h-11" onClick={onCreate}>
              Create engagement
            </Button>
          ) : null}
        </header>
      </div>
      {shown.length ? (
        <ul className="divide-y divide-border border-y border-border">
          {shown.map((item) => (
            <li key={item.id}>
              <Link href={engagementPath(item.id)} className={row}>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 text-[15px] font-medium break-words text-strong">{item.title}</span>
                  <StatusBadge {...STAGE[item.stage]} />
                </span>
                <span className="text-sm text-muted-foreground">
                  {item.owner} owns it. {item.next ? `Next: ${item.next.title}, ${item.next.due ? `due ${due(item.next.due)}` : "no date yet"}.` : "No open milestone."}
                </span>
                {item.next?.blocker ? (
                  <span className="text-sm text-foreground">
                    Held up: {item.next.blocker.reason} {item.next.blocker.owner} can clear it.
                  </span>
                ) : null}
                <span className="text-sm text-foreground">Next decision: {item.nextDecision}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{archived ? "None are archived." : "There are no engagements with this client yet."}</p>
      )}
      {away.length || archived ? (
        <button type="button" onClick={() => onArchived(!archived)} className="justify-self-start rounded-sm text-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11">
          {archived ? "Show the ones in use" : `Show ${away.length} archived`}
        </button>
      ) : null}
    </Canvas>
  );
}
