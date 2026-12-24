"use client";

import { Authenticated, Unauthenticated, useQueries } from "convex/react";
import { useMemo, useState, type ReactNode } from "react";

import { isRefusal } from "@/components/engineering-os/library/provider";
import { useConvexReady } from "@/components/providers/convex-ready";
import { Button } from "@/components/ui/button";
import { api } from "../../../convex/_generated/api";

function Alone({ children }: { children: ReactNode }) {
  return <main className="grid min-h-dvh place-items-center bg-background p-4 text-[15px] text-foreground">{children}</main>;
}

/** All a page of the team's says to anyone it is not for: the same words src/proxy.ts gives anyone signed out. */
export function StaffMissing() {
  return (
    <Alone>
      <h1 className="font-normal">Not found.</h1>
    </Alone>
  );
}

/**
 * Around every page of the admin desk. Nothing of the page is drawn until the server has said this person is on the
 * Vistrial team, and it goes at once if that ends. Every query and change on the page is checked by the server as well.
 */
export function StaffOnly({ children }: { children: ReactNode }) {
  const [attempt, setAttempt] = useState(0);
  if (!useConvexReady()) return <StaffMissing />;
  return (
    <>
      <Authenticated>
        <Asked key={attempt} onRetry={() => setAttempt((count) => count + 1)}>
          {children}
        </Asked>
      </Authenticated>
      <Unauthenticated>
        <StaffMissing />
      </Unauthenticated>
    </>
  );
}

function Asked({ onRetry, children }: { onRetry: () => void; children: ReactNode }) {
  // useQueries hands a refusal back as a value, so access taken away while a page is open clears it.
  const { platform } = useQueries(useMemo(() => ({ platform: { query: api.platform.get, args: {} } }), [])) as { platform: object | Error | undefined };
  return <StaffAnswer answer={platform} onRetry={onRetry}>{children}</StaffAnswer>;
}

export function StaffAnswer({ answer, onRetry, children }: { answer: object | Error | undefined; onRetry: () => void; children: ReactNode }) {
  if (answer === undefined) return <main aria-busy className="min-h-dvh bg-background" />;
  if (!(answer instanceof Error)) return children;
  if (isRefusal(answer)) return <StaffMissing />;
  return (
    <Alone>
      <div className="grid justify-items-center gap-4">
        <p role="alert">This could not be loaded.</p>
        <Button onClick={onRetry}>Try again</Button>
      </div>
    </Alone>
  );
}
