import { notFound } from "next/navigation";

import { ShellStory } from "./story";

export const metadata = { title: "Workspace shell story", robots: { index: false, follow: false } };

/** ?path=/app/... or /admin/os/... for the current place and the list it belongs to, and ?theme=light|dark. */
export default async function ShellStoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const query = await searchParams;
  const pick = (key: string, fallback: string) => (typeof query[key] === "string" ? (query[key] as string) : fallback);
  return <ShellStory path={pick("path", "/admin/os/library")} theme={pick("theme", "light")} />;
}
