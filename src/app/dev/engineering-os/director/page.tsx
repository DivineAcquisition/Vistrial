import { notFound } from "next/navigation";

import { storyDesk, storyEvidence, storyPlan, type DirectorState } from "./example";
import { DirectorStory } from "./story";

export const metadata = { title: "Director story", robots: { index: false, follow: false } };

/** ?state=desk|empty|twins|evidence|proposed|running|partial|budget|paused|stale|blocked|cancelled|complete|reader and ?theme=light|dark. */
export default async function DirectorStoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const query = await searchParams;
  const state = typeof query.state === "string" ? query.state : "proposed";
  const plan = ["desk", "empty", "twins", "evidence"].includes(state) ? null : storyPlan(state as DirectorState);
  return <DirectorStory theme={typeof query.theme === "string" ? query.theme : "light"} plan={plan} desk={storyDesk(state !== "empty", state === "twins")} evidence={state === "evidence" ? storyEvidence() : null} />;
}
