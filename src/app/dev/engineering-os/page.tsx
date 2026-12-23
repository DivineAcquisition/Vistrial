import { notFound } from "next/navigation";

import { storyExample, storyRoles } from "./example";
import { EngineeringOsStory } from "./story";

export const metadata = { title: "Engineering OS story", robots: { index: false, follow: false } };

/** ?state=operator|reader|reviewed|problem|empty|loading|denied|unavailable and ?theme=light|dark, for screenshots. */
export default async function EngineeringOsStoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const query = await searchParams;
  return <EngineeringOsStory example={storyExample()} roles={storyRoles()} state={typeof query.state === "string" ? query.state : "operator"} theme={typeof query.theme === "string" ? query.theme : "light"} />;
}
