"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ENGINEERING_OS_PATH } from "@/lib/shell/navigation";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

/** The way to Engineering OS, for people the server has just said are on the team. Where it is off, that is said, not hidden. */
export function EngineeringOsCard({ on }: { on: boolean }) {
  const frame = "grid gap-0.5 rounded-[12px] border border-border bg-card px-4 py-3 text-sm";
  if (!on)
    return (
      <div className={frame}>
        <p className="font-medium text-strong">Engineering OS</p>
        <p className="text-muted-foreground">Switched off here. It runs only on the development site, with invented data.</p>
      </div>
    );
  return (
    <Link href={ENGINEERING_OS_PATH} className={`${frame} hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring`}>
      <span className="font-medium text-strong">Engineering OS</span>
      <span className="text-muted-foreground">Agents & Skills and the example engagement. Invented data only.</span>
    </Link>
  );
}

/** The team's own controls. Drawn only inside StaffOnly. */
export function StaffDesk({ engineeringOs }: { engineeringOs: boolean }) {
  const grants = useQuery(api.staff.listMine, {});
  const platform = useQuery(api.platform.get, {});
  const grant = useMutation(api.staff.grant);
  const enter = useMutation(api.staff.enter);
  const setHalt = useMutation(api.platform.setHalt);
  const [workspaceId, setWorkspaceId] = useState("");
  const [reason, setReason] = useState("");
  const [opened, setOpened] = useState("");
  const [error, setError] = useState("");

  return (
    <div className="grid gap-6">
      {platform?.platformAdmin ? <EngineeringOsCard on={engineeringOs} /> : null}
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setError("");
          void grant({ workspaceId: workspaceId as Id<"workspaces">, reason, hours: 4 })
            .then(() => setReason(""))
            .catch(() => setError("Not found."));
        }}
      >
        <label className="grid gap-2 text-sm" htmlFor="grant-workspace">
          Workspace id
          <Input id="grant-workspace" value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)} />
        </label>
        <label className="grid gap-2 text-sm" htmlFor="grant-reason">
          Reason
          <Input id="grant-reason" value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit">Create grant</Button>
      </form>
      <ul className="grid gap-3">
        {(grants ?? []).map((row: { id: string; workspaceId: Id<"workspaces"> }) => (
          <li key={row.id}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setOpened("");
                void enter({ workspaceId: row.workspaceId })
                  .then((workspace) => setOpened(workspace.name))
                  .catch(() => setOpened(""));
              }}
            >
              Open grant
            </Button>
          </li>
        ))}
      </ul>
      {opened ? <p className="text-sm text-foreground">{opened}</p> : null}
      <div className="grid gap-2">
        <p className="text-sm text-muted-foreground">{platform?.halted ? "Agents are halted." : "Agents are not halted."}</p>
        <Button type="button" variant="secondary" onClick={() => void setHalt({ halted: !platform?.halted })}>
          {platform?.halted ? "Resume the platform" : "Halt the platform"}
        </Button>
      </div>
    </div>
  );
}
