"use client";

import { useQueries } from "convex/react";
import { useMemo } from "react";

import { Sheet, SheetDescription, SheetHeader, SheetPanel, SheetPopup, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { EvidenceRef } from "../../../../convex/lib/engineeringOs/director/shapes";
import { Failed, Gone, Retry, isRefusal } from "../library/provider";
import type { EvidenceView } from "./words";

/** A source as the plan read it, with the place in question marked. Its words are shown as words, whatever they say. */
export function SourceText({ data }: { data: EvidenceView }) {
  return (
    <div className="grid gap-4">
      {data.changedSince ? <p className="text-sm text-foreground">This source has changed since. These are the words the plan was made from.</p> : null}
      <dl className="grid gap-1">
        {data.parts.map((part) => (
          <div key={part.id} aria-current={part.id === data.part ? "true" : undefined} className={cn("grid gap-0.5 rounded-md px-3 py-2", part.id === data.part && "bg-(--shell-select,var(--accent))")}>
            <dt className="text-[13px] text-muted-foreground">
              {part.label}
              {part.id === data.part ? <span className="sr-only">, the place this rests on</span> : null}
            </dt>
            <dd className="text-[15px] break-words text-foreground">{part.text ?? "Not given"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Live({ workspaceId, planRow, place, onRetry }: { workspaceId: Id<"workspaces">; planRow: string; place: EvidenceRef; onRetry: () => void }) {
  const { evidence } = useQueries(useMemo(() => ({ evidence: { query: api.engineeringOsDirector.evidence, args: { workspaceId, planRow, ...place } } }), [workspaceId, planRow, place])) as { evidence: EvidenceView | Error | undefined };
  const known = evidence && !(evidence instanceof Error) ? evidence : null;
  return (
    <>
      <SheetHeader className="gap-1.5">
        <SheetTitle className="pr-10 leading-tight">{known?.title ?? "Source"}</SheetTitle>
        {known ? (
          <SheetDescription>
            {known.client}. Version {known.revision}.
          </SheetDescription>
        ) : null}
      </SheetHeader>
      <SheetPanel>{evidence instanceof Error ? isRefusal(evidence) ? <Gone /> : <Failed onRetry={onRetry} /> : known ? <SourceText data={known} /> : <p role="status" className="text-sm text-muted-foreground">Loading.</p>}</SheetPanel>
    </>
  );
}

/** Opens one place in a source. It is read from the server each time, so it shows nothing to someone who has lost access. */
export function EvidenceSheet({ workspaceId, planRow, place, open, onOpenChange }: { workspaceId: Id<"workspaces">; planRow: string; place: EvidenceRef | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetPopup className="max-w-lg duration-(--shell-motion,200ms)">{place ? <Retry>{(retry) => <Live workspaceId={workspaceId} planRow={planRow} place={place} onRetry={retry} />}</Retry> : null}</SheetPopup>
    </Sheet>
  );
}
