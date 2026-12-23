"use client";

import { useConvexConnectionState, useMutation, useQueries } from "convex/react";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { ShellProvider, type WorkspaceShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui/button";
import { describeError } from "@/lib/errors/user-error";
import { ENGINEERING_OS_PATH } from "@/lib/shell/navigation";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { isRefusal } from "../library/provider";
import { PATIENCE_MS, usePast } from "../use-past";
import { OpenWorkspaceForm, OsMessage, OsRefused, OsShell, type Desk, type DeskWorkspace } from "./views";

const CHOICE = "vistrial.os.workspace.v1";
const readChoice = () => {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(CHOICE);
  } catch {
    return null;
  }
};

/** Who this is and what they may work in, asked once. A refusal, a fault and a slow answer are three different pages. */
export function OsDesk({ onSignOut, children }: { onSignOut: () => void; children: ReactNode }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <LiveDesk key={attempt} onSignOut={onSignOut} onRetry={() => setAttempt((count) => count + 1)}>
      {children}
    </LiveDesk>
  );
}

function LiveDesk({ onSignOut, onRetry, children }: { onSignOut: () => void; onRetry: () => void; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  // useQueries hands a refusal back as a value, so access taken away while a page is open clears it at once.
  const { desk } = useQueries(useMemo(() => ({ desk: { query: api.staff.engineeringOsDesk, args: {} } }), [])) as { desk: Desk | Error | undefined };
  const connection = useConvexConnectionState();
  const [openedAt] = useState(() => Date.now());
  const impatient = usePast(openedAt + PATIENCE_MS);
  const [chosen, setChosen] = useState<string | null>(readChoice);

  if (desk instanceof Error) {
    if (isRefusal(desk)) return <OsRefused onSignOut={onSignOut} />;
    return <OsMessage kind="error" title="This could not be loaded." detail="Something went wrong on our side. Nothing has been changed." action={<Button onClick={onRetry}>Try again</Button>} />;
  }
  if (!desk) {
    if (impatient && !connection.isWebSocketConnected) return <OsMessage kind="error" title="Engineering OS can't be reached." detail="The backend is not answering. This page returns on its own when it does." />;
    return (
      <main aria-busy className="grid min-h-dvh place-items-center bg-background p-4">
        <p role="status" className="text-sm text-muted-foreground">
          Loading.
        </p>
      </main>
    );
  }
  const current = desk.workspaces.find((row) => row.workspaceId === chosen) ?? desk.workspaces[0];
  if (!current) return <OsMessage kind="empty" title="You are not on any client work yet." detail="A Platform Admin adds you to a workspace. It shows here as soon as they do." />;
  return (
    <OsShell
      pathname={pathname}
      desk={desk}
      current={current}
      onChoose={(workspaceId) => {
        setChosen(workspaceId);
        try {
          window.localStorage.setItem(CHOICE, workspaceId);
        } catch {
          // Blocked storage: it still opens, it just is not remembered.
        }
        // The page on screen may show a record of the workspace being left.
        router.push(ENGINEERING_OS_PATH);
      }}
    >
      {/* Keyed, so nothing loaded or typed for one workspace is ever shown under another, or after access was renewed. */}
      <OpenWorkspace key={`${current.workspaceId}:${current.openUntil}`} workspace={current}>
        {children}
      </OpenWorkspace>
    </OsShell>
  );
}

function OpenWorkspace({ workspace, children }: { workspace: DeskWorkspace; children: ReactNode }) {
  const open = useMutation(api.staff.openEngineeringOs);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ended = usePast(workspace.openUntil);
  const { workspaceId, role } = workspace;
  const shell = useMemo<WorkspaceShell>(() => ({ workspaceId: workspaceId as Id<"workspaces">, role, setupDone: true, agents: [] }), [workspaceId, role]);
  if (workspace.openUntil !== null && !ended) return <ShellProvider value={shell}>{children}</ShellProvider>;
  return (
    <OpenWorkspaceForm
      name={workspace.name}
      saving={saving}
      problem={problem}
      onOpen={(input) => {
        setSaving(true);
        setProblem(null);
        // On success the desk answers again with a new end time, and the page takes the form's place.
        open({ workspaceId, ...input })
          .catch((error: unknown) => setProblem(describeError(error, "That did not open. Try again.").message))
          .finally(() => setSaving(false));
      }}
    />
  );
}
