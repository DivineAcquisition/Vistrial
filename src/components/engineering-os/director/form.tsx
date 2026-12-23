"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { describeError } from "@/lib/errors/user-error";
import { FocusHeading, Problem } from "../library/forms";
import { day, plural } from "../library/words";
import type { Desk } from "./words";

export type PlanRequest = { clientId: string; request: string; ceiling: number; rehearse: boolean };

/** Two clients can share a name. Then each also says when it was added and what there is about it. */
export function clientLabel(client: Desk["clients"][number], all: Desk["clients"]) {
  const twins = all.filter((row) => row.name === client.name).length > 1;
  return twins ? `${client.name}, added ${day(client.addedAt)}, ${plural(client.sources, "source")}` : client.name;
}

/** What to prepare, for whom and with how much. It asks for a plan and starts nothing. `onSubmit` returns what was wrong, or null. */
export function PlanForm({ desk, first, title, action, onSubmit, onCancel }: { desk: Pick<Desk, "clients" | "ceiling" | "mostUnits" | "mostWords">; first?: PlanRequest; title?: string; action: string; onSubmit: (request: PlanRequest) => Promise<string | null>; onCancel?: () => void }) {
  const id = useId();
  const [clientId, setClientId] = useState(first?.clientId ?? "");
  const [request, setRequest] = useState(first?.request ?? "");
  const [ceiling, setCeiling] = useState(String(first?.ceiling ?? desk.ceiling));
  const [rehearse, setRehearse] = useState(first?.rehearse ?? true);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (working) return;
        if (!clientId) return setProblem("Choose a client first.");
        if (!request.trim()) return setProblem("Say what you want prepared.");
        setWorking(true);
        setProblem(null);
        try {
          setProblem(await onSubmit({ clientId, request: request.trim(), ceiling: Number(ceiling), rehearse }));
        } catch (error) {
          setProblem(describeError(error, "That did not work. Nothing was started. Try again.").message);
        } finally {
          setWorking(false);
        }
      }}
    >
      {title ? <FocusHeading>{title}</FocusHeading> : null}
      <div className="grid gap-1.5">
        <span className="text-sm font-medium text-foreground">Client</span>
        <Select aria-label="Client" value={clientId} options={[{ value: "", label: "Choose a client" }, ...desk.clients.map((row) => ({ value: row.id as string, label: clientLabel(row, desk.clients) }))]} onChange={(event) => setClientId(event.target.value)} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-request`}>What should Director prepare?</Label>
        <Textarea id={`${id}-request`} rows={2} maxLength={desk.mostWords} value={request} placeholder="Prepare my discovery call." aria-describedby={problem ? `${id}-problem` : undefined} onChange={(event) => setRequest(event.target.value)} />
      </div>
      <div className="grid max-w-40 gap-1.5">
        <Label htmlFor={`${id}-units`}>Most units to use</Label>
        <Input id={`${id}-units`} type="number" inputMode="numeric" min={1} max={desk.mostUnits} step={1} value={ceiling} aria-describedby={`${id}-units-note`} onChange={(event) => setCeiling(event.target.value)} />
      </div>
      <p id={`${id}-units-note`} className="-mt-2 text-sm text-muted-foreground">
        Pretend units. Nothing is charged.
      </p>
      <ChoiceRow control={<Checkbox checked={rehearse} onCheckedChange={(on) => setRehearse(on === true)} />} label="Practise a failure: the first read of the reports will fail" />
      {problem ? (
        <div id={`${id}-problem`}>
          <Problem>{problem}</Problem>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" loading={working} disabled={working} className="pointer-coarse:min-h-11">
          {action}
        </Button>
        {onCancel ? (
          <Button variant="ghost" disabled={working} onClick={onCancel}>
            Go back
          </Button>
        ) : null}
      </div>
    </form>
  );
}
