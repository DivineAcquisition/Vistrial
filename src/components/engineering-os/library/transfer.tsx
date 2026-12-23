"use client";

import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { StatusBadge } from "@/components/ui/status-badge";
import { Blockers, DecisionForm, FocusHeading } from "./forms";
import { OutputFields } from "./output";
import { TRANSFER, list, moment, plural, type TransferDetail } from "./words";

/** One share or transfer: both results next to each other, what is wrong, and the decision. */
export function TransferView({ data, comparing, problem, onCompare, onApprove, onCancel, onReverse, onBack }: { data: TransferDetail; comparing: boolean; problem: string | null; onCompare: () => void; onApprove: (note: string) => Promise<string | null>; onCancel: (reason: string) => Promise<string | null>; onReverse: (reason: string) => Promise<string | null>; onBack: () => void }) {
  const { evidence, status, intent } = data;
  const open = status === "candidate" || status === "passed";
  const wording = evidence?.differences.filter((row) => row.kind === "wording").length ?? 0;
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <header className="grid gap-2">
        <Button variant="ghost" size="sm" className="-ml-2 justify-self-start" onClick={onBack}>
          Back to Agents & Skills
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          <FocusHeading className="text-xl">
            {intent === "share" ? "Share" : "Transfer"} {data.skill}
          </FocusHeading>
          <StatusBadge {...TRANSFER[status]} />
        </div>
        <p className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
          {status === "committed"
            ? intent === "share"
              ? `${data.target} was allowed to use this version. ${data.source} stayed its owner.`
              : `${data.target} was made the owner of this version. ${data.source} could still use it.`
            : intent === "share"
              ? `${data.target} would be allowed to use this version. ${data.source} would stay its owner.`
              : `${data.target} would own this version. ${data.source} could still use it.`} Never moved: {list(data.neverMoved.map((row) => row.toLowerCase()))}.
        </p>
        <p className="text-sm text-muted-foreground">Why: {data.reason}</p>
      </header>

      {evidence ? (
        <>
          <Panel as="section" className="grid gap-3 p-5" aria-label="Result of the comparison">
            <h3 className="text-base font-semibold text-strong">{evidence.problems.length ? "They do not match" : "They match"}</h3>
            {evidence.problems.length ? <Blockers items={evidence.problems} /> : <p className="text-sm text-foreground">Every plan, figure and rule is the same.{wording ? ` ${plural(wording, "place")} ${wording === 1 ? "uses" : "use"} different words, which is allowed.` : ""}</p>}
            <p className="text-sm text-muted-foreground">
              Both were given the same invented brief. Compared by {evidence.by}, {moment(evidence.at)}.
            </p>
          </Panel>
          <div className="grid gap-4 md:grid-cols-2">
            {[
              { title: `${data.source}, the owner`, value: evidence.source },
              { title: `${data.target}, the candidate`, value: evidence.candidate },
            ].map((side) => (
              <Panel as="section" key={side.title} className="grid content-start gap-4 p-5">
                <h3 className="text-base font-semibold text-strong">{side.title}</h3>
                <OutputFields value={side.value} differences={evidence.differences} />
              </Panel>
            ))}
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing has been compared yet, so {data.target} can do nothing with it.</p>
      )}

      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      {data.failure && status === "failed" ? <p className="text-sm text-foreground">Refused: {data.failure} Nothing changed. To try again, start a new one from the skill.</p> : null}
      {data.decision ? (
        <p className="text-sm text-foreground">
          Approved by {data.decision.by}, {moment(data.decision.at)}: {data.decision.note}
        </p>
      ) : null}

      {data.operator && open ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Panel as="section" className="grid content-start gap-4 p-5">
            {status === "candidate" ? (
              <>
                <h3 className="text-base font-semibold text-strong">Compare them</h3>
                <p className="text-sm text-muted-foreground">Runs both on the same brief. It gives {data.target} no permission, whatever the result.</p>
                <Button variant="primary" className="justify-self-start" loading={comparing} disabled={comparing} onClick={onCompare}>
                  Run the comparison
                </Button>
              </>
            ) : (
              <>
                <h3 className="text-base font-semibold text-strong">{intent === "share" ? "Allow it" : "Change the owner"}</h3>
                {data.stale.length ? (
                  <>
                    <Blockers items={data.stale} />
                    <Button variant="secondary" className="justify-self-start" loading={comparing} disabled={comparing} onClick={onCompare}>
                      Compare again
                    </Button>
                  </>
                ) : (
                  <DecisionForm action={intent === "share" ? `Share with ${data.target}` : `Make ${data.target} the owner`} confirm="I have read both results." seen={evidence?.digest} onSubmit={onApprove} />
                )}
              </>
            )}
          </Panel>
          <Panel as="section" className="grid content-start gap-4 p-5">
            <h3 className="text-base font-semibold text-strong">Or leave things as they are</h3>
            <DecisionForm action={`Cancel this ${intent}`} variant="secondary" onSubmit={onCancel} />
          </Panel>
        </div>
      ) : null}
      {data.operator && data.reversal ? (
        <Panel as="section" className="grid gap-4 p-5">
          <h3 className="text-base font-semibold text-strong">Give it back</h3>
          {data.reversal.length ? (
            <Blockers items={data.reversal} />
          ) : (
            <>
              <p className="text-sm text-muted-foreground">Makes {data.source} the owner again. Nobody gains or loses the use of it.</p>
              <DecisionForm action={`Make ${data.source} the owner again`} variant="secondary" confirm="I have read what this changes." onSubmit={onReverse} />
            </>
          )}
        </Panel>
      ) : null}

      <section className="grid gap-2">
        <h3 className="text-sm font-medium text-strong">History</h3>
        <ol className="grid gap-3">
          {data.events.map((row) => (
            <li key={row.id} className="grid gap-0.5 text-sm">
              <span className="text-foreground">{row.summary}</span>
              <span className="text-muted-foreground">
                {row.by}, {moment(row.at)}: {row.reason}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
