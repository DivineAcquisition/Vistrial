import { notFound } from "next/navigation";

import { Blocks, type Block } from "@/components/engineering-os/present/blocks";
import { capacityBlocks } from "@/components/engineering-os/present/capacity";
import { FIXTURES, capacityTargetCents } from "../../../../../convex/lib/engineeringOs/fixtures";
import { StoryTheme } from "../../story-theme";

export const metadata = { title: "Engineering OS pieces", robots: { index: false, follow: false } };

const { engagement } = FIXTURES.meridian;
const AT = Date.UTC(2026, 11, 23, 15);

/** Every piece a result can be made of, with the invented reporting example. ?theme=light|dark. Nothing here is a client's page. */
export default async function VisualsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const query = await searchParams;
  const blocks: Block[] = [
    { kind: "text", text: engagement.statement },
    ...capacityBlocks(engagement, capacityTargetCents(engagement)),
    { kind: "evidence", summary: "What this rests on", points: ["The client's own words, not yet checked against a record", "The system the reports come from is unknown", "52 Fridays a year, with none taken off"] },
    {
      kind: "timeline",
      empty: "Nothing has happened yet.",
      events: [
        { id: "3", at: AT, what: "The manager said no to one report, so the client did not receive it.", by: "Dana Reyes", why: "A figure was out of date" },
        { id: "2", at: AT - 3_600_000, what: "A report arrived without a due date.", by: "Dana Reyes" },
      ],
    },
  ];
  return (
    <main data-workspace-shell className="min-h-dvh bg-background px-4 py-10 text-foreground">
      <StoryTheme theme={query.theme === "dark" ? "dark" : "light"} />
      <h1 className="mx-auto mb-7 max-w-3xl text-2xl text-strong">Meridian Advisory (fictional)</h1>
      <Blocks value={blocks} />
    </main>
  );
}
