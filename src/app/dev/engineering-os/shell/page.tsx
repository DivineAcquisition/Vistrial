import { notFound } from "next/navigation";

import { ShellStory } from "./story";

export const metadata = { title: "Workspace shell story", robots: { index: false, follow: false } };

/** ?path=/app/... for the current place, ?theme=light|dark, ?os=off for someone who may not open Engineering OS. */
export default async function ShellStoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const query = await searchParams;
  const pick = (key: string, fallback: string) => (typeof query[key] === "string" ? (query[key] as string) : fallback);
  return <ShellStory path={pick("path", "/app/engineering-os/library")} theme={pick("theme", "light")} os={pick("os", "on") === "on"} />;
}
