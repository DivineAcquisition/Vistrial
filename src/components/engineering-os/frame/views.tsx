"use client";

import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { ThemeToggle } from "@/components/app/theme-toggle";
import { VistrialMark } from "@/components/brand/vistrial-mark";
import { ArrowUpRight, Settings } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ShellFrame } from "@/components/workspace-shell/workspace-shell";
import type { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { productLink } from "@/lib/marketing/hosts";
import { osNavigation } from "@/lib/shell/navigation";

export type Desk = FunctionReturnType<typeof api.staff.engineeringOsDesk>;
export type DeskWorkspace = Desk["workspaces"][number];

const GROUPS = osNavigation();
/** The server allows 1 to 72. */
const HOURS = [4, 8, 24, 72];
const MIN_REASON = 8;

/** A whole page saying one thing, for everyone who gets no further. */
export function OsMessage({ kind, title, detail, action }: { kind: "permission" | "error" | "empty"; title: string; detail: string; action?: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-4 text-foreground">
      <EmptyState kind={kind} title={title} detail={detail} action={action} />
    </main>
  );
}

/** The same words for everyone refused, so it does not say which part was missing. */
export function OsRefused({ onSignOut }: { onSignOut: () => void }) {
  return (
    <OsMessage
      kind="permission"
      title="Not found."
      detail="This page is for the Vistrial team, and only opens with two-factor sign-in. If that is you, check that two-factor is on and that you used your team account."
      action={
        <Button variant="secondary" onClick={onSignOut}>
          Sign in with another account
        </Button>
      }
    />
  );
}

/** Asks for one workspace to be opened. Drawn in place of the page until it is. */
export function OpenWorkspaceForm({ name, saving, problem, onOpen }: { name: string; saving: boolean; problem: string | null; onOpen: (input: { reason: string; hours: number }) => void }) {
  const [reason, setReason] = useState("");
  const [hours, setHours] = useState(HOURS[0]);
  const [short, setShort] = useState(false);
  const wrong = short ? "Say a little more, so the log makes sense later." : problem;
  return (
    <form
      noValidate
      className="mx-auto grid w-full max-w-lg gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        const tooShort = reason.trim().length < MIN_REASON;
        setShort(tooShort);
        if (!tooShort) onOpen({ reason: reason.trim(), hours });
      }}
    >
      <header className="grid gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-strong">Open {name}</h1>
        <p className="text-[15px] text-muted-foreground">Say why you need it and for how long. Both are logged, and it closes by itself when the time is up.</p>
      </header>
      <div className="grid gap-2">
        <label htmlFor="os-reason" className="text-sm font-medium text-foreground">
          What are you working on?
        </label>
        <Input id="os-reason" value={reason} maxLength={200} aria-invalid={short || undefined} aria-describedby={wrong ? "os-problem" : undefined} onChange={(event) => setReason(event.target.value)} />
      </div>
      <div className="grid max-w-48 gap-2">
        <span className="text-sm font-medium text-foreground">For how long?</span>
        <Select aria-label="For how long?" value={String(hours)} options={HOURS.map((value) => ({ value: String(value), label: `${value} hours` }))} onChange={(event) => setHours(Number(event.target.value))} />
      </div>
      {wrong ? (
        <p id="os-problem" role="alert" className="text-sm text-destructive">
          {wrong}
        </p>
      ) : null}
      <Button type="submit" disabled={saving} className="min-h-11 justify-self-start sm:min-h-9">
        {saving ? "Opening" : `Open for ${hours} hours`}
      </Button>
    </form>
  );
}

function OtherPlaces() {
  // Drawn only after signing in, so there is always a window to read.
  const host = typeof window === "undefined" ? null : window.location.host;
  return (
    <>
      <Link href="/admin" className="shell-row">
        <Settings aria-hidden className="size-4.5 shrink-0" />
        Admin desk
      </Link>
      <a href={productLink("app", "/app", host)} className="shell-row">
        <ArrowUpRight aria-hidden className="size-4.5 shrink-0" />
        Vistrial app
      </a>
      <span className="flex items-center gap-2 px-2 text-sm text-(--shell-quiet) sm:hidden">
        <ThemeToggle /> Light or dark
      </span>
    </>
  );
}

/** The team's layout: the workspace shell with Engineering OS's own list, and none of the customer app's questions. */
export function OsShell({ pathname, desk, current, onChoose, children }: { pathname: string; desk: Desk; current: DeskWorkspace; onChoose: (workspaceId: Id<"workspaces">) => void; children: ReactNode }) {
  return (
    <ShellFrame
      groups={GROUPS}
      pathname={pathname}
      client={null}
      scope={(onNavigate) => (
        <div className="grid gap-2 px-2 pt-1">
          <p className="flex items-center gap-2 text-sm font-semibold text-strong">
            <VistrialMark /> Engineering OS
          </p>
          {desk.workspaces.length > 1 ? (
            <Select
              aria-label="Choose a workspace"
              density="compact"
              value={current.workspaceId}
              options={desk.workspaces.map((row) => ({ value: row.workspaceId, label: row.name }))}
              onChange={(event) => {
                onChoose(event.target.value as Id<"workspaces">);
                onNavigate?.();
              }}
            />
          ) : (
            <p className="text-[13px] text-(--shell-quiet)">{current.name}</p>
          )}
        </div>
      )}
      foot={() => <OtherPlaces />}
    >
      {children}
    </ShellFrame>
  );
}
