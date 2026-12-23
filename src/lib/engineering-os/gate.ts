import { notFound } from "next/navigation";
import { connection } from "next/server";

import { webEnvironment } from "./environment";

/** First thing in every Engineering OS page: a missing page unless this server is switched on. Decided per request, never while building. */
export async function requireEngineeringOs(): Promise<void> {
  await connection();
  if (!webEnvironment().ok) notFound();
}
