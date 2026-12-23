import type { Id } from "../../../convex/_generated/dataModel";
import type { MutationCtx } from "../../../convex/_generated/server";

type Tester = { run<T>(work: (ctx: MutationCtx) => Promise<T>): Promise<T> };

/** For tests: archives an agent in one organization, and returns a way to take that back as if it never happened. */
export async function archiveAgent(t: unknown, workspaceId: Id<"workspaces">, key: string): Promise<() => Promise<void>> {
  const tester = t as Tester;
  const id = await tester.run((ctx) => ctx.db.insert("agentLifecycles", { workspaceId, kind: "agent", key, state: "archived", revision: 1, reviewPending: false, changedBy: "test", changedAt: Date.now() }));
  return () => tester.run((ctx) => ctx.db.delete(id));
}
