import { v, type Infer } from "convex/values";

import { problemWith } from "../../../../convex/lib/engineeringOs/validate";
import { Canvas, Comparison, Evidence, Figure, Timeline } from "./parts";

/**
 * A result described as data, for when something other than a person's code lays it out. Only these five kinds exist,
 * each with only these fields, and every word is drawn as text: markup or script inside one is shown, never run. The
 * boundary a client's copy will need is in docs/engineering-os/interface-foundation.md, section 6.
 */
const text = v.union(v.string(), v.null());
export const blockValidator = v.union(
  v.object({ kind: v.literal("text"), text: v.string() }),
  v.object({
    kind: v.literal("figures"),
    figures: v.array(v.object({ label: v.string(), value: text, unit: v.optional(v.string()), basis: v.union(v.literal("measured"), v.literal("confirmed"), v.literal("estimated"), v.literal("unverified")), source: v.string(), note: v.optional(v.string()) })),
  }),
  v.object({ kind: v.literal("comparison"), caption: v.string(), beforeLabel: v.string(), afterLabel: v.string(), changeLabel: v.optional(v.string()), rows: v.array(v.object({ label: v.string(), before: text, after: text, change: v.optional(v.string()) })) }),
  v.object({ kind: v.literal("evidence"), summary: v.string(), points: v.array(v.string()) }),
  v.object({ kind: v.literal("timeline"), empty: v.string(), events: v.array(v.object({ id: v.string(), at: v.number(), what: v.string(), by: v.optional(v.string()), why: v.optional(v.string()) })) }),
);
export type Block = Infer<typeof blockValidator>;

/** The blocks, or what is wrong with them. One bad block refuses them all: a result with a hole in it misleads. */
export function readBlocks(value: unknown): { ok: true; blocks: Block[] } | { ok: false; problem: string } {
  const problem = problemWith(v.array(blockValidator), value);
  return problem ? { ok: false, problem } : { ok: true, blocks: value as Block[] };
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "text":
      return <p className="text-[15px] leading-relaxed text-foreground">{block.text}</p>;
    case "figures":
      return (
        <dl className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {block.figures.map((figure) => (
            <Figure key={figure.label} {...figure} />
          ))}
        </dl>
      );
    case "comparison":
      return <Comparison {...block} />;
    case "evidence":
      return (
        <Evidence summary={block.summary}>
          <ul className="grid gap-1">
            {block.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </Evidence>
      );
    case "timeline":
      return <Timeline {...block} />;
  }
}

/** `flush`: against the left edge, for blocks inside a card rather than on a page of their own. */
export function Blocks({ value, flush = false }: { value: unknown; flush?: boolean }) {
  const read = readBlocks(value);
  if (!read.ok) return <p className="text-sm text-muted-foreground">This result could not be read, so none of it is shown.</p>;
  return (
    <Canvas className={flush ? "mx-0" : undefined}>
      {read.blocks.map((block, index) => (
        <BlockView key={index} block={block} />
      ))}
    </Canvas>
  );
}
