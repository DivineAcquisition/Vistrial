import { notFound } from "next/navigation";

import { storyAdvisor, storyAgent, storyLibrary, storyPreview, storyTransfer } from "./example";
import { LibraryStory } from "./story";

export const metadata = { title: "Agents & Skills story", robots: { index: false, follow: false } };

/** ?state=agents|skills|archived|empty|noResults|agent|advisor|advisorReader|review|candidate|passed|refused|loading|denied|unavailable|failed and ?theme=light|dark. */
export default async function LibraryStoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const query = await searchParams;
  const state = typeof query.state === "string" ? query.state : "agents";
  const transfer = state === "candidate" || state === "passed" || state === "refused" ? storyTransfer(state === "refused" ? "failed" : state) : null;
  return <LibraryStory state={state} theme={typeof query.theme === "string" ? query.theme : "light"} library={storyLibrary(state === "archived")} transfer={transfer} preview={storyPreview} agent={state.startsWith("advisor") ? storyAdvisor(state === "advisorReader") : storyAgent()} />;
}
