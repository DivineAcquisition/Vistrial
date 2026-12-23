"use client";

import { useConvexConnectionState, useMutation, useQueries } from "convex/react";
import { useMemo, useRef, useState } from "react";

import { useConvexReady } from "@/components/providers/convex-ready";
import { useWorkspaceShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Sheet, SheetHeader, SheetPanel, SheetPopup, SheetTitle } from "@/components/ui/sheet";
import { describeError } from "@/lib/errors/user-error";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { PATIENCE_MS, usePast } from "../use-past";
import { LibraryView, type Filter, type Shown } from "./lists";
import { AgentPanel, ChangeReview, OutputStep, PanelSkeleton, Receipt, SimpleStep, SkillPanel, type Step } from "./panels";
import { TransferView } from "./transfer";
import { STATE, plural, reasonWords, type AgentDetail, type Library, type Output, type Preview, type SkillDetail, type TransferDetail } from "./words";

type Item = { kind: "agent" | "skill"; id: string };
type Workspace = { workspaceId: Id<"workspaces"> };

const STALE_WORDS = "This changed since you looked. Read it again, then confirm.";
const newId = () => crypto.randomUUID();
/** Failures the server returns rather than throws, in words. Null when it was done. */
const refusal = (result: { outcome: string; blockers?: string[]; problems?: string[] }) => (result.outcome === "stale" ? STALE_WORDS : result.outcome === "blocked" || result.outcome === "failed" ? [...(result.blockers ?? []), ...(result.problems ?? [])].join(" ") : null);

export function LibraryScreen() {
  const ready = useConvexReady();
  const shell = useWorkspaceShell();
  if (!ready) return <LibraryView state={{ kind: "unavailable" }} />;
  if (!shell) return <LibraryView state={{ kind: "loading" }} />;
  // Keyed, so nothing read for one organization is ever drawn under another.
  return <LiveLibrary key={shell.workspaceId} workspaceId={shell.workspaceId} />;
}

export function LiveLibrary({ workspaceId }: Workspace) {
  const { library } = useQueries(useMemo(() => ({ library: { query: api.engineeringOsLibrary.library, args: { workspaceId } } }), [workspaceId])) as { library: Library | Error | undefined };
  const connection = useConvexConnectionState();
  const [openedAt] = useState(() => Date.now());
  const [shown, setShown] = useState<Shown>("agents");
  const [filter, setFilter] = useState<Filter>("inUse");
  const [search, setSearch] = useState("");
  const [item, setItem] = useState<Item | null>(null);
  const [open, setOpen] = useState(false);
  const [transferId, setTransferId] = useState<string | null>(null);
  const cameFrom = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const data = library instanceof Error ? undefined : library;
  const ended = usePast(data?.accessEndsAt ?? null);
  const impatient = usePast(openedAt + PATIENCE_MS);

  if (library instanceof Error || ended) return <LibraryView state={{ kind: "denied" }} />;
  if (!data) return <LibraryView state={{ kind: impatient && !connection.isWebSocketConnected ? "unavailable" : "loading" }} />;
  if (transferId) {
    return (
      <LiveTransfer
        key={transferId}
        workspaceId={workspaceId}
        transferId={transferId as Id<"engineeringOsTransfers">}
        onBack={() => {
          setTransferId(null);
          requestAnimationFrame(() => heading.current?.focus());
        }}
      />
    );
  }
  return (
    <>
      <LibraryView
        headingRef={heading}
        state={{
          kind: "ready",
          data,
          shown,
          filter,
          search,
          onShown: setShown,
          onFilter: setFilter,
          onSearch: setSearch,
          onOpen: (next, from) => {
            if (next.kind === "transfer") return setTransferId(next.id);
            cameFrom.current = from;
            setItem({ kind: next.kind, id: next.id });
            setOpen(true);
          },
        }}
      />
      <Sheet open={open} onOpenChange={setOpen}>
        {/* The row may be gone when the sheet closes: an archived agent leaves this list. Then the heading takes the focus. */}
        <SheetPopup className="max-w-xl max-sm:w-full" finalFocus={() => (cameFrom.current?.isConnected ? cameFrom.current : heading.current)}>
          {item ? (
            <ItemPanel
              key={`${item.kind}:${item.id}`}
              workspaceId={workspaceId}
              item={item}
              onTransfer={(id) => {
                setOpen(false);
                setTransferId(id);
              }}
            />
          ) : null}
        </SheetPopup>
      </Sheet>
    </>
  );
}

function ItemPanel({ workspaceId, item, onTransfer }: Workspace & { item: Item; onTransfer: (id: string) => void }) {
  const [step, setStep] = useState<Step>({ kind: "detail" });
  const [note, setNote] = useState<string | null>(null);
  const change = useMutation(api.engineeringOsLibrary.changeState);
  const review = useMutation(api.engineeringOsLibrary.review);
  const endUse = useMutation(api.engineeringOsLibrary.endUse);
  const start = useMutation(api.engineeringOsLibrary.start);
  const run = useMutation(api.engineeringOsLibrary.runExample);
  // One id for one decision, so pressing twice or a lost connection never does it twice.
  const [operation, setOperation] = useState(newId);
  const go = (next: Step) => {
    setOperation(newId());
    setNote(null);
    setStep(next);
  };
  const back = () => go({ kind: "detail" });

  const to = step.kind === "change" ? step.to : null;
  const workId = step.kind === "output" ? step.workId : null;
  const answers = useQueries(
    useMemo(
      () => ({
        detail:
          item.kind === "agent"
            ? { query: api.engineeringOsLibrary.agent, args: { workspaceId, roleId: item.id } as Record<string, string> }
            : { query: api.engineeringOsLibrary.skill, args: { workspaceId, key: item.id } as Record<string, string> },
        ...(to ? { preview: { query: api.engineeringOsLibrary.preview, args: { workspaceId, kind: item.kind, key: item.id, to } } } : {}),
        ...(workId ? { output: { query: api.engineeringOsLibrary.output, args: { workspaceId, workId } } } : {}),
      }),
      [workspaceId, item.kind, item.id, to, workId],
    ),
  );
  const detail = answers.detail as AgentDetail | SkillDetail | Error | undefined;
  const preview = answers.preview as Preview | Error | undefined;
  const output = answers.output as Output | Error | undefined;
  const title = detail && !(detail instanceof Error) ? (item.kind === "agent" ? detail.name : `${detail.name}, version ${(detail as SkillDetail).version}`) : item.kind === "agent" ? "Agent" : "Skill";

  const gone = <EmptyState bare kind="permission" title="Not found." detail="You can no longer open this." action={step.kind === "detail" ? undefined : <Button onClick={back}>Go back</Button>} />;

  /** Runs a decision. A changed picture needs a new one, so it also needs a new id. */
  const decide = async <R extends { outcome: string; blockers?: string[]; eventId: string | null }>(work: Promise<R>, receipt: (result: R) => Extract<Step, { kind: "receipt" }>) => {
    const result = await work;
    const refused = refusal(result);
    if (refused) setOperation(newId());
    else setStep(receipt(result));
    return refused;
  };

  const body = () => {
    if (detail instanceof Error) return gone;
    if (!detail) return <PanelSkeleton />;
    if (step.kind === "receipt") return <Receipt {...step} onBack={back} />;
    if (step.kind === "output") return output instanceof Error ? gone : output ? <OutputStep data={output} onBack={back} /> : <PanelSkeleton />;
    if (step.kind === "change") {
      if (preview instanceof Error) return gone;
      if (!preview) return <PanelSkeleton />;
      return (
        <ChangeReview
          preview={preview}
          onBack={back}
          onDecide={(seen, reason, guidance) =>
            decide(change({ workspaceId, operationId: operation, kind: item.kind, key: item.id, to: step.to, reason, ...(guidance ? { guidance } : {}), expectedRevision: seen.revision, previewDigest: seen.digest, confirmed: true }), (result) => ({
              kind: "receipt",
              title: result.outcome === "changed" ? `${result.subject} is now ${STATE[result.to].label.toLowerCase()}` : "Done",
              lines: result.outcome === "changed" ? ["Work asked for before this can no longer run. The history shows how many jobs that was, once they are marked.", `${plural(result.paused, "schedule")} paused.`, ...(result.from === "archived" ? ["Someone has to review it before it can be active."] : [])] : [],
              reference: result.eventId,
            }))
          }
        />
      );
    }
    if (step.kind === "review") {
      return <SimpleStep title={`Review ${title}`} lines={["Look at its skills, who uses them and its history first.", "This clears the mark left by the restore. It does not make it active."]} action="Mark as reviewed" onBack={back} onSubmit={(reason) => decide(review({ workspaceId, operationId: operation, kind: item.kind, key: item.id, note: reason, expectedRevision: detail.revision }), (result) => ({ kind: "receipt", title: "Reviewed", lines: ["It can now be made active, as a separate step."], reference: result.eventId }))} />;
    }
    if (step.kind === "endUse") {
      return <SimpleStep title={`End ${step.name}'s use of ${step.skill}`} lines={["Its queued work with this skill will not run.", "Everyone else keeps theirs, and the owner does not change."]} action="End its use" variant="destructive" onBack={back} onSubmit={(reason) => decide(endUse({ workspaceId, operationId: operation, roleId: step.roleId, skillSlug: step.skillSlug, version: step.version, reason }), (result) => ({ kind: "receipt", title: `${step.name} may no longer use it`, lines: ["Nothing else changed."], reference: result.eventId }))} />;
    }
    if (step.kind === "start" && item.kind === "skill") {
      const skill = detail as SkillDetail;
      return (
        <SimpleStep
          title={step.intent === "share" ? `Share with ${step.target}` : `Transfer to ${step.target}`}
          lines={[step.intent === "share" ? `${skill.owner.name} stays the owner.` : `${step.target} would become the owner. ${skill.owner.name} could still use it.`, "This only sets up a comparison. Nothing is allowed until you approve it."]}
          action="Set up the comparison"
          onBack={back}
          onSubmit={async (reason) => {
            const result = await start({ workspaceId, operationId: operation, sourceRoleId: skill.owner.id, targetRoleId: step.targetId, skillSlug: skill.slug, version: skill.version, intent: step.intent, reason });
            if (result.outcome === "started") onTransfer(result.transferId);
            else setOperation(newId());
            return refusal(result);
          }}
        />
      );
    }
    return item.kind === "agent" ? (
      <AgentPanel
        data={detail as AgentDetail}
        onStep={go}
        onRun={(skillSlug, version) => {
          setNote(null);
          run({ workspaceId, roleId: item.id, skillSlug, version, file: true })
            .then((result) => setNote(result.ok ? "The example is running. It appears below." : `It did not run. ${reasonWords(result.reason)}.`))
            .catch((error: unknown) => setNote(describeError(error, "It did not run. Try again.").message));
        }}
      />
    ) : (
      <SkillPanel data={detail as SkillDetail} onStep={go} />
    );
  };

  return (
    <>
      <SheetHeader>
        <SheetTitle className="pr-8">{title}</SheetTitle>
        <p role="status" className="text-sm text-muted-foreground empty:hidden">
          {note}
        </p>
      </SheetHeader>
      <SheetPanel>{body()}</SheetPanel>
    </>
  );
}

function LiveTransfer({ workspaceId, transferId, onBack }: Workspace & { transferId: Id<"engineeringOsTransfers">; onBack: () => void }) {
  const { transfer } = useQueries(useMemo(() => ({ transfer: { query: api.engineeringOsLibrary.transfer, args: { workspaceId, transferId } } }), [workspaceId, transferId])) as { transfer: TransferDetail | Error | undefined };
  const compare = useMutation(api.engineeringOsLibrary.compare);
  const approve = useMutation(api.engineeringOsLibrary.approve);
  const cancel = useMutation(api.engineeringOsLibrary.cancel);
  const reverse = useMutation(api.engineeringOsLibrary.reverse);
  const [comparing, setComparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (transfer instanceof Error) return <LibraryView state={{ kind: "denied" }} />;
  if (!transfer) return <LibraryView state={{ kind: "loading" }} />;
  const base = () => ({ workspaceId, transferId, operationId: newId() });
  return (
    <TransferView
      data={transfer}
      comparing={comparing}
      problem={problem}
      onBack={onBack}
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
