import type { ReactNode } from "react";

import { ChevronDown } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * The few pieces Engineering OS uses to show a result: a canvas, a figure, a comparison, the evidence behind it and
 * what happened. Each takes plain values and draws them as text; none takes markup.
 */

/** A column wide enough to read, with room between its sections. `wide` for something laid side by side. */
export function Canvas({ wide = false, children, className }: { wide?: boolean; children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto grid w-full min-w-0 content-start gap-7", wide ? "max-w-6xl" : "max-w-3xl", className)}>{children}</div>;
}

export type Basis = "measured" | "confirmed" | "estimated" | "unverified";
/** An unverified figure says so in its own words, in `source`. */
const BASIS: Record<Basis, string | null> = { measured: "Measured", confirmed: "Confirmed by a person", estimated: "An estimate", unverified: null };

/** One figure with what it counts, how sure it is and where it came from. A missing one says so; it is never drawn as zero. */
export function Figure({ label, value, unit, basis, source, note }: { label: string; value: string | null; unit?: string; basis: Basis; source: string; note?: string }) {
  return (
    <div className="grid content-start gap-1">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="grid gap-1">
        {value === null ? (
          <span className="text-[15px] text-foreground">Not known yet</span>
        ) : (
          <span className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-2xl leading-tight font-semibold text-strong tabular-nums">{value}</span>
            {unit ? <span className="text-sm text-foreground">{unit}</span> : null}
          </span>
        )}
        <span className="text-[13px] text-muted-foreground">
          {BASIS[basis] ? `${BASIS[basis]}. ` : ""}
          {source}
        </span>
        {note ? <span className="text-[13px] text-foreground tabular-nums">{note}</span> : null}
      </dd>
    </div>
  );
}

export type ComparisonRow = { label: string; before: string | null; after: string | null; change?: string };

/** Two states of the same things, as a table. On a phone each row stacks and keeps its column names beside its values. */
export function Comparison({ caption, beforeLabel, afterLabel, changeLabel, rows }: { caption: string; beforeLabel: string; afterLabel: string; changeLabel?: string; rows: ComparisonRow[] }) {
  const cell = "tabular-nums max-sm:flex max-sm:justify-between max-sm:gap-4 max-sm:py-0.5 sm:py-2.5 sm:pl-4 sm:text-right";
  const name = "text-[13px] text-muted-foreground sm:hidden";
  return (
    <table className="w-full border-collapse text-[15px] max-sm:block">
      <caption className="pb-2 text-left text-sm font-medium text-strong max-sm:block">{caption}</caption>
      <thead className="max-sm:sr-only">
        <tr className="border-b border-border text-[13px] text-muted-foreground">
          <th scope="col" className="py-2 text-left font-normal">
            <span className="sr-only">What is compared</span>
          </th>
          {[beforeLabel, afterLabel, ...(changeLabel ? [changeLabel] : [])].map((label) => (
            <th key={label} scope="col" className="py-2 pl-4 text-right font-normal">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="max-sm:block">
        {rows.map((row) => (
          <tr key={row.label} className="border-b border-border max-sm:block max-sm:py-3">
            <th scope="row" className="text-left font-normal text-foreground max-sm:block max-sm:pb-1 max-sm:font-medium sm:py-2.5">
              {row.label}
            </th>
            <td className={cn(cell, "text-foreground")}>
              <span aria-hidden className={name}>{beforeLabel}</span>
              {row.before ?? "Not known"}
            </td>
            <td className={cn(cell, "text-strong")}>
              <span aria-hidden className={name}>{afterLabel}</span>
              {row.after ?? "Not known"}
            </td>
            {changeLabel ? (
              <td className={cn(cell, "font-medium text-strong")}>
                <span aria-hidden className={name}>{changeLabel}</span>
                {row.change ?? "Not known"}
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What something rests on, closed until asked for. */
export function Evidence({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group border-y border-border">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        {summary}
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="pb-4 text-sm text-foreground">{children}</div>
    </details>
  );
}

export type TimelineEvent = { id: string; at: number; what: string; by?: string; why?: string };

const moment = (at: number) => new Date(at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

/** What really happened, newest first. Only recorded events: nothing here stands for work still going on. */
export function Timeline({ events, empty }: { events: TimelineEvent[]; empty: string }) {
  if (!events.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="grid">
      {events.map((event, index) => (
        <li key={event.id} className="relative grid gap-0.5 pb-4 pl-5 text-sm last:pb-0">
          <span aria-hidden className="absolute top-1.5 left-0 size-2 rounded-full border-2 border-border bg-background" />
          {index < events.length - 1 ? <span aria-hidden className="absolute top-4 bottom-0 left-[3px] w-px bg-border" /> : null}
          <span className="text-foreground">{event.what}</span>
          <span className="text-[13px] text-muted-foreground">
            {[event.by, moment(event.at)].filter(Boolean).join(", ")}
            {event.why ? `: ${event.why}` : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}
