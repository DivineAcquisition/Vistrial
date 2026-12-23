"use client";

import { useMutation, useQueries } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Component, useMemo, useState, type ReactNode } from "react";

import { useWorkspaceShell } from "@/components/shell/shell-context";
import { Sheet, SheetDescription, SheetHeader, SheetPanel, SheetPopup, SheetTitle } from "@/components/ui/sheet";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Failed, Gone, Retry, isRefusal, newId } from "../library/provider";
import { Canvas } from "../present/parts";
import { EngagementForm } from "./forms";
import { ClientView, ClientsView } from "./list";
import { PanelBody, problemOf } from "./panels";
import { Latest, Timeline } from "./timeline";
import { EngagementView, type Panel } from "./view";
import { clientPath, engagementPath, readView, type ClientList, type Clients, type Engagement } from "./words";

/** The parts that load their own pages throw when access ends. The page around them says so; they only have to go quiet. */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <p className="text-sm text-muted-foreground">This could not be loaded.</p> : this.props.children;
  }
}

function Waiting() {
  return (
    <Canvas>
      <p role="status" className="text-sm text-muted-foreground">
        Loading.
      </p>
    </Canvas>
  );
}

/** One answer from the server, or the page that stands in for it: loading, not found, or a fault that can be tried again. */
function Answer<T>({ answer, onRetry, children }: { answer: T | Error | undefined; onRetry: () => void; children: (data: T) => ReactNode }) {
  if (answer instanceof Error) return <Canvas>{isRefusal(answer) ? <Gone /> : <Failed onRetry={onRetry} />}</Canvas>;
  return answer === undefined ? <Waiting /> : children(answer);
}

export function EngagementsPage() {
  const shell = useWorkspaceShell();
  const client = useSearchParams().get("client");
  if (!shell) return <Waiting />;
  // Keyed by both, so a late answer about one client can never be drawn under another.
  return <Retry key={`${shell.workspaceId}:${client ?? ""}`}>{(retry) => (client ? <OneClient workspaceId={shell.workspaceId} clientId={client} onRetry={retry} /> : <AllClients workspaceId={shell.workspaceId} onRetry={retry} />)}</Retry>;
}

function AllClients({ workspaceId, onRetry }: { workspaceId: Id<"workspaces">; onRetry: () => void }) {
  const { clients } = useQueries(useMemo(() => ({ clients: { query: api.engagements.clients, args: { workspaceId } } }), [workspaceId])) as { clients: Clients | Error | undefined };
  return <Answer answer={clients} onRetry={onRetry}>{(data) => <ClientsView data={data} />}</Answer>;
}

function OneClient({ workspaceId, clientId, onRetry }: { workspaceId: Id<"workspaces">; clientId: string; onRetry: () => void }) {
  const router = useRouter();
  const archived = useSearchParams().get("show") === "archived";
  const { list } = useQueries(useMemo(() => ({ list: { query: api.engagements.list, args: { workspaceId, clientId } } }), [workspaceId, clientId])) as { list: ClientList | Error | undefined };
  const create = useMutation(api.engagements.create);
  const [creating, setCreating] = useState(false);
  const [operationId, setOperation] = useState(newId);
  return (
    <Answer answer={list} onRetry={onRetry}>
      {(data) => (
        <>
          <ClientView data={data} archived={archived} onArchived={(show) => router.replace(`${clientPath(clientId)}${show ? "&show=archived" : ""}`)} onCreate={() => setCreating(true)} />
          <Sheet open={creating} onOpenChange={setCreating}>
            <SheetPopup className="max-w-lg duration-(--shell-motion,200ms)">
              <SheetHeader className="gap-1.5">
                <SheetTitle className="pr-10 leading-tight">Create an engagement</SheetTitle>
                <SheetDescription>
                  For {data.client.name}, {data.client.second}. It starts in discovery, with nothing linked.
                </SheetDescription>
              </SheetHeader>
              <SheetPanel>
                <EngagementForm
                  owners={data.owners}
                  onSubmit={async ({ title, objective, ownerMemberId, nextDecision, targetDate }) => {
                    const receipt = await create({ workspaceId, operationId, clientId, title, objective, ownerMemberId, nextDecision, targetDate });
                    if (receipt.outcome === "done" && receipt.id) router.push(engagementPath(receipt.id));
                    else setOperation(newId());
                    return problemOf(receipt);
                  }}
                />
              </SheetPanel>
            </SheetPopup>
          </Sheet>
        </>
      )}
    </Answer>
  );
}

export function EngagementPage({ engagementId }: { engagementId: string }) {
  const shell = useWorkspaceShell();
  if (!shell) return <Waiting />;
  return <Retry key={`${shell.workspaceId}:${engagementId}`}>{(retry) => <OneEngagement workspaceId={shell.workspaceId} engagementId={engagementId} onRetry={retry} />}</Retry>;
}

function OneEngagement({ workspaceId, engagementId, onRetry }: { workspaceId: Id<"workspaces">; engagementId: string; onRetry: () => void }) {
  const view = readView(useSearchParams().get("view"));
  const { engagement } = useQueries(useMemo(() => ({ engagement: { query: api.engagements.get, args: { workspaceId, engagementId } } }), [workspaceId, engagementId])) as { engagement: Engagement | Error | undefined };
  const [panel, setPanel] = useState<Panel | null>(null);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const show = (next: Panel) => {
    setPanel(next);
    setCount((now) => now + 1);
    setOpen(true);
  };
  return (
    <Answer answer={engagement} onRetry={onRetry}>
      {(data) => (
        <>
          <EngagementView
            data={data}
            view={view}
            latest={
              <Quiet>
                <Latest workspaceId={workspaceId} engagementId={engagementId} />
              </Quiet>
            }
            timeline={
              <Quiet>
                <Timeline workspaceId={workspaceId} engagementId={engagementId} />
              </Quiet>
            }
            onOpen={show}
          />
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetPopup className="max-w-lg duration-(--shell-motion,200ms)">{panel ? <PanelBody key={count} workspaceId={workspaceId} data={data} panel={panel} onClose={() => setOpen(false)} onPanel={show} /> : null}</SheetPopup>
          </Sheet>
        </>
      )}
    </Answer>
  );
}
