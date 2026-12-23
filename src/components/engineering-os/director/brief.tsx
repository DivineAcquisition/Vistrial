import type { ReactNode } from "react";

import type { StepOutput } from "../../../../convex/engineeringOsDirector";
import type { EvidenceRef } from "../../../../convex/lib/engineeringOs/director/shapes";
import type { PlanView } from "./words";

type OpenEvidence = (ref: EvidenceRef) => void;
type Places = { sources: PlanView["sources"]; onOpen: OpenEvidence };

/** What a line rests on, by name. Each opens the exact place, read again from the server. */
export function Refs({ refs, sources, onOpen }: { refs: EvidenceRef[] } & Places) {
  if (!refs.length) return null;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px]">
      {refs.map((ref) => {
        const source = sources.find((row) => row.key === ref.source && row.revision === ref.revision);
        const name = `${source?.title ?? "A source"}, ${(source?.parts.find((part) => part.id === ref.part)?.label ?? ref.part).toLowerCase()}`;
        return (
          <button key={`${ref.source}@${ref.revision}#${ref.part}`} type="button" onClick={() => onOpen(ref)} className="rounded-sm text-left text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11">
            <span className="sr-only">Source: </span>
            {name}
          </button>
        );
      })}
    </span>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-base font-semibold text-strong">{title}</h3>
      {children}
    </section>
  );
}

const Lines = ({ children }: { children: ReactNode }) => <ul className="grid gap-3 text-[15px] text-foreground">{children}</ul>;
const Line = ({ words, refs, places }: { words: string; refs: EvidenceRef[]; places: Places }) => (
  <li className="grid gap-0.5">
    {words}
    <Refs refs={refs} {...places} />
  </li>
);
const Plain = ({ items }: { items: string[] }) => (
  <ul className="grid gap-1 text-[15px] text-foreground">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

/** The brief, made to be read before a call. Every word of it came with the run: nothing is worked out here. */
export function Brief({ value, ...places }: { value: Extract<StepOutput, { kind: "brief" }>["value"] } & Places) {
  return (
    <div className="grid gap-7">
      <Part title="Current process">
        <p className="text-[15px] text-foreground">{value.process.words}</p>
        <Refs refs={value.process.evidence} {...places} />
      </Part>
      <Part title="What they want">
        <p className="text-[15px] text-foreground">{value.target.words}</p>
        {value.target.calculation ? <p className="text-sm text-foreground tabular-nums">{value.target.calculation}</p> : null}
        <p className="text-sm font-medium text-foreground">{value.target.caveat}</p>
        <Refs refs={value.target.evidence} {...places} />
      </Part>
      <Part title="Risks">{value.risks.length ? <Lines>{value.risks.map((row) => <Line key={row.words} words={row.words} refs={row.evidence} places={places} />)}</Lines> : <p className="text-[15px] text-foreground">None were found in the sources.</p>}</Part>
      {value.commitments.length ? <Part title="Still promised">{<Lines>{value.commitments.map((row) => <Line key={row.words} words={row.words} refs={row.evidence} places={places} />)}</Lines>}</Part> : null}
      <Part title="Questions for the call">
        <Plain items={value.questions} />
      </Part>
      <Part title="Next decision">
        <p className="text-[15px] text-foreground">{value.nextDecision}</p>
        <p className="text-sm text-muted-foreground">Internal. It has not been shared with the client.</p>
      </Part>
      {value.assumptions.length || value.incomplete.length ? (
        <Part title="Assumed or missing">
          <Plain items={[...value.assumptions, ...value.incomplete]} />
        </Part>
      ) : null}
    </div>
  );
}

const FACT: Record<string, string> = { leads: "Team leads", hoursNow: "Hours each, today", day: "Day", hoursTarget: "Hours each, wanted", rateCents: "Staff time, an hour", weeksPerYear: "Weeks a year", managerApproves: "Approval rule", platform: "Where reports live" };
const RESULT = { approved: "Approved", denied: "Denied", unclear: "Not clear" } as const;

/** What one step handed over. Each kind has its own layout; none shows stored data as it is. */
export function StepResult({ output, ...places }: { output: StepOutput } & Places) {
  if (output.kind === "brief") return <p className="text-sm text-foreground">The brief is at the top of this page.</p>;
  if (output.kind === "process")
    return (
      <dl className="grid gap-3 text-sm">
        {output.value.facts.map((row) => (
          <div key={row.key} className="grid gap-0.5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-x-4">
            <dt className="text-muted-foreground">{FACT[row.key] ?? row.key}</dt>
            <dd className="grid gap-0.5 text-foreground">
              {row.value === null ? "Not said" : row.key === "rateCents" ? `$${Number(row.value) / 100}` : row.value}
              {row.basis === "assumed" ? " (assumed)" : null}
              <Refs refs={row.evidence} {...places} />
            </dd>
          </div>
        ))}
      </dl>
    );
  if (output.kind === "decisions")
    return (
      <Lines>
        {output.value.decisions.map((row) => (
          <Line key={row.what} words={`${RESULT[row.result]}: ${row.what}`} refs={row.evidence} places={places} />
        ))}
        {output.value.commitments.map((row) => (
          <Line key={row.what} words={`Still promised: ${row.what}`} refs={row.evidence} places={places} />
        ))}
        {output.value.decisions.length + output.value.commitments.length ? null : <li>No earlier decisions or promises are on record.</li>}
      </Lines>
    );
  return (
    <Lines>
      <li>{output.value.reports === 1 ? "1 report" : `${output.value.reports} reports`}, not counting copies.</li>
      {output.value.duplicates.map((row) => <Line key={`d${row.title}`} words={`Arrived twice: ${row.title}`} refs={row.evidence} places={places} />)}
      {output.value.missingDates.map((row) => <Line key={`m${row.title}`} words={`No deadline: ${row.title}`} refs={row.evidence} places={places} />)}
      {output.value.conflicts.map((row) => <Line key={`c${row.title}`} words={row.title} refs={row.evidence} places={places} />)}
    </Lines>
  );
}
