"use client";

import { useMutation, useQueries } from "convex/react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { describeError } from "@/lib/errors/user-error";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { transferPath } from "./filters";
import { AgentPanel, ChangeReview, ItemHeader, PanelSkeleton, Receipt, SimpleStep, SkillPanel, type Step } from "./panels";
import { Failed, isRefusal } from "./provider";
import { STATE, plural, reasonWords, type AgentDetail, type Preview, type SkillDetail } from "./words";

export type Item = { kind: "agent" | "skill"; id: string };

export const STALE_WORDS = "This changed since you looked. Read it again, then confirm.";
export const newId = () => crypto.randomUUID();
/** Failures the server returns rather than throws, in words. Null when it was done. */
export const refusal = (result: { outcome: string; blockers?: string[]; problems?: string[] }) => (result.outcome === "stale" ? STALE_WORDS : result.outcome === "blocked" || result.outcome === "failed" ? [...(result.blockers ?? []), ...(result.problems ?? [])].join(" ") : null);

export const Gone = ({ action }: { action?: ReactNode }) => <EmptyState bare kind="permission" title="Not found." detail="There is nothing here that you can open." action={action} />;

/**
 * One agent or skill, with everything that can be asked of it. The side panel and the full page are this same thing:
 * `frame` puts the title where each wants it, and `page` gives it more room.
 */
export function ItemView({ workspaceId, item, page = false, frame, onRetry }: { workspaceId: Id<"workspaces">; item: Item; page?: boolean; frame: (parts: { title: string; detail: string | null; body: ReactNode }) => ReactNode; onRetry: () => void }) {
  const router = useRouter();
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
  const answers = useQueries(
    useMemo(
      () => ({
        detail:
          item.kind === "agent"
            ? { query: api.engineeringOsLibrary.agent, args: { workspaceId, roleId: item.id } as Record<string, string> }
            : { query: api.engineeringOsLibrary.skill, args: { workspaceId, key: item.id } as Record<string, string> },
        ...(to ? { preview: { query: api.engineeringOsLibrary.preview, args: { workspaceId, kind: item.kind, key: item.id, to } } } : {}),
      }),
      [workspaceId, item.kind, item.id, to],
    ),
  );
  const detail = answers.detail as AgentDetail | SkillDetail | Error | undefined;
  const preview = answers.preview as Preview | Error | undefined;
  const known = detail && !(detail instanceof Error) ? detail : null;
  const title = known ? (item.kind === "agent" ? known.name : `${known.name}, version ${(known as SkillDetail).version}`) : item.kind === "agent" ? "Agent" : "Skill";

  /** Runs a decision. A changed picture needs a new one, so it also needs a new id. */
  const decide = async <R extends { outcome: string; blockers?: string[]; eventId: string | null }>(work: Promise<R>, receipt: (result: R) => Extract<Step, { kind: "receipt" }>) => {
    const result = await work;
    const refused = refusal(result);
    if (refused) setOperation(newId());
    else setStep(receipt(result));
    return refused;
  };

  const body = () => {
    if (detail instanceof Error) return isRefusal(detail) ? <Gone /> : <Failed onRetry={onRetry} />;
    if (!detail) return <PanelSkeleton />;
    if (step.kind === "receipt") return <Receipt {...step} onBack={back} />;
    if (step.kind === "change") {
      if (preview instanceof Error) return isRefusal(preview) ? <Gone /> : <Failed onRetry={onRetry} />;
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
            if (result.outcome === "started") router.push(transferPath(result.transferId));
            else setOperation(newId());
            return refusal(result);
          }}
        />
      );
    }
    return item.kind === "agent" ? (
      <AgentPanel
        page={page}
        data={detail as AgentDetail}
        onStep={go}
        onRun={(skillSlug, version) => {
          setNote(null);
          run({ workspaceId, roleId: item.id, skillSlug, version, file: true })
            .then((result) => setNote(result.ok ? "The example is running. Its result will appear here." : `It did not run. ${reasonWords(result.reason)}.`))
            .catch((error: unknown) => setNote(describeError(error, "It did not run. Try again.").message));
        }}
      />
    ) : (
      <SkillPanel page={page} data={detail as SkillDetail} onStep={go} />
    );
  };

  const narrow = step.kind !== "detail";
  return frame({
    title,
    detail: known && "job" in known ? known.job : null,
    body: (
      <div className="grid gap-6">
        {known ? <ItemHeader data={known} /> : null}
        <p role="status" className="text-sm text-foreground empty:hidden">
          {note}
        </p>
        <div className={page && narrow ? "max-w-2xl" : undefined}>{body()}</div>
      </div>
    ),
  });
}
