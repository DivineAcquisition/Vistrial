"use client";

import { useMutation, useQueries } from "convex/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { Sheet, SheetDescription, SheetHeader, SheetPanel, SheetPopup, SheetTitle } from "@/components/ui/sheet";
import { describeError } from "@/lib/errors/user-error";
import { LIBRARY_PATH } from "@/lib/shell/navigation";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Canvas } from "../present/parts";
import { BackLink, Trail } from "./back-link";
import { agentPath, readFilters, skillPath, writeFilters, type Filters } from "./filters";
import { Gone, ItemView, STALE_WORDS, newId, refusal, type Item } from "./item";
import { LibraryStatus, LibraryView, rowId } from "./lists";
import { OutputFields } from "./output";
import { Failed, Retry, isRefusal, useLibrary } from "./provider";
import { TransferView } from "./transfer";
import { moment, type Output, type TransferDetail } from "./words";

/** The side panel needs room beside the list. Below this a row opens its page instead. */
const WIDE = "(min-width: 1024px)";

export function LibraryList() {
  const { workspaceId, data, search, setSearch, place, setPlace } = useLibrary();
  const query = useSearchParams();
  const filters = readFilters(query);
  const [item, setItem] = useState<Item | null>(null);
  const [open, setOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const cameFrom = useRef<HTMLElement | null>(null);

  // Coming back from a page: the same place in the list, with the row that was opened in focus.
  useLayoutEffect(() => {
    if (!place.row) return;
    window.scrollTo({ top: place.scroll, behavior: "instant" });
    (document.getElementById(place.row) ?? heading.current)?.focus({ preventScroll: true });
    // Only on arrival. Later changes are the person's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setFilters = (next: Filters) => {
    const address = `${LIBRARY_PATH}${writeFilters(next)}`;
    // Agents or Skills is a step Back can undo. Narrowing a list is not worth one each time.
    if (next.view !== filters.view) window.history.pushState(null, "", address);
    else window.history.replaceState(null, "", address);
  };
  return (
    <>
      <LibraryView
        headingRef={heading}
        data={data}
        filters={filters}
        search={search}
        onFilters={setFilters}
        onSearch={setSearch}
        onOpen={(event, next) => {
          setPlace({ query: writeFilters(filters), scroll: window.scrollY, row: rowId(next.kind, next.id) });
          // A new tab, or a narrow screen: leave the link to do what links do.
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !window.matchMedia(WIDE).matches) return;
          event.preventDefault();
          cameFrom.current = event.currentTarget;
          setItem(next);
          setOpen(true);
        }}
      />
      <Sheet open={open} onOpenChange={setOpen}>
        {/* The row may be gone when the panel closes: an archived agent leaves this list. Then the heading takes the focus. */}
        <SheetPopup className="max-w-xl duration-(--shell-motion,200ms)" finalFocus={() => (cameFrom.current?.isConnected ? cameFrom.current : heading.current)}>
          {item ? (
            <Retry key={`${item.kind}:${item.id}`}>
              {(retry) => (
                <ItemView
                  workspaceId={workspaceId}
                  item={item}
                  onRetry={retry}
                  frame={({ title, detail, body }) => (
                    <>
                      <SheetHeader className="gap-1.5">
                        <SheetTitle className="pr-10 leading-tight">{title}</SheetTitle>
                        {detail ? <SheetDescription>{detail}</SheetDescription> : null}
                        <Link href={item.kind === "agent" ? agentPath(item.id) : skillPath(item.id)} className="justify-self-start text-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">
                          Open the full page
                        </Link>
                      </SheetHeader>
                      <SheetPanel>{body}</SheetPanel>
                    </>
                  )}
                />
              )}
            </Retry>
          ) : null}
        </SheetPopup>
      </Sheet>
    </>
  );
}

const listHref = (query: string) => `${LIBRARY_PATH}${query}`;

/** An agent or a skill on a page of its own, for a phone, a direct link, or work that needs the room. */
export function ItemPage({ item }: { item: Item }) {
  const { workspaceId, place } = useLibrary();
  return (
    <Retry>
      {(retry) => (
        <ItemView
          page
          workspaceId={workspaceId}
          item={item}
          onRetry={retry}
          frame={({ title, detail, body }) => (
            <Canvas wide className="gap-5">
              <BackLink href={listHref(place.query)} />
              <header className="grid gap-1.5">
                <h1 className="text-2xl font-semibold tracking-tight text-strong">{title}</h1>
                {detail ? <p className="max-w-2xl text-[15px] text-muted-foreground">{detail}</p> : null}
              </header>
              {body}
            </Canvas>
          )}
        />
      )}
    </Retry>
  );
}

/** One finished result, as it was made and under the agent that made it. */
export function ResultPage({ workId }: { workId: string }) {
  return <Retry>{(retry) => <LiveResult workId={workId as Id<"engineeringOsWork">} onRetry={retry} />}</Retry>;
}

function LiveResult({ workId, onRetry }: { workId: Id<"engineeringOsWork">; onRetry: () => void }) {
  const { workspaceId, place } = useLibrary();
  const { output } = useQueries(useMemo(() => ({ output: { query: api.engineeringOsLibrary.output, args: { workspaceId, workId } } }), [workspaceId, workId])) as { output: Output | Error | undefined };
  if (output instanceof Error) return <Canvas>{[<BackLink key="back" href={listHref(place.query)} />, isRefusal(output) ? <Gone key="gone" /> : <Failed key="failed" onRetry={onRetry} />]}</Canvas>;
  if (!output) return <LibraryStatus kind="loading" />;
  return (
    <Canvas className="max-w-5xl">
      <div className="grid gap-3">
        <Trail listHref={listHref(place.query)} parent={{ href: agentPath(output.agentId), name: output.agent }} />
        <header className="grid gap-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-strong">{output.skill}</h1>
          <p className="text-[15px] text-muted-foreground">
            Made by {output.agent} for {output.client}, {moment(output.at)}. {output.version === null ? "Its version was not recorded, so it is not known." : `Version ${output.version}.`}
          </p>
        </header>
      </div>
      <OutputFields value={output.output} />
    </Canvas>
  );
}

export function TransferPage({ transferId }: { transferId: string }) {
  return <Retry>{(retry) => <LiveTransfer transferId={transferId as Id<"engineeringOsTransfers">} onRetry={retry} />}</Retry>;
}

function LiveTransfer({ transferId, onRetry }: { transferId: Id<"engineeringOsTransfers">; onRetry: () => void }) {
  const { workspaceId, place } = useLibrary();
  const { transfer } = useQueries(useMemo(() => ({ transfer: { query: api.engineeringOsLibrary.transfer, args: { workspaceId, transferId } } }), [workspaceId, transferId])) as { transfer: TransferDetail | Error | undefined };
  const compare = useMutation(api.engineeringOsLibrary.compare);
  const approve = useMutation(api.engineeringOsLibrary.approve);
  const cancel = useMutation(api.engineeringOsLibrary.cancel);
  const reverse = useMutation(api.engineeringOsLibrary.reverse);
  const [comparing, setComparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (transfer instanceof Error) return <Canvas>{[<BackLink key="back" href={listHref(place.query)} />, isRefusal(transfer) ? <Gone key="gone" /> : <Failed key="failed" onRetry={onRetry} />]}</Canvas>;
  if (!transfer) return <LibraryStatus kind="loading" />;
  const base = () => ({ workspaceId, transferId, operationId: newId() });
  return (
    <TransferView
      data={transfer}
      comparing={comparing}
      problem={problem}
      backHref={listHref(place.query)}
      onCompare={() => {
        setComparing(true);
        setProblem(null);
        compare(base())
          .then((result) => setProblem(result.outcome === "stale" ? STALE_WORDS : null))
          .catch((error: unknown) => setProblem(describeError(error, "The comparison did not run. Try again.").message))
          .finally(() => setComparing(false));
      }}
      // The comparison's own digest makes a second press of the same decision find nothing left to approve.
      onApprove={async (note) => refusal(await approve({ ...base(), evidenceDigest: transfer.evidence!.digest, note, confirmed: true }))}
      onCancel={async (reason) => refusal(await cancel({ ...base(), reason }))}
      onReverse={async (reason) => refusal(await reverse({ ...base(), expectedOwnerRevision: transfer.ownerRevision, reason }))}
    />
  );
}
