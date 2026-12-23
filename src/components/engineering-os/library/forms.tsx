"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { AlertTriangle } from "@/components/icons";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceRow } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { describeError } from "@/lib/errors/user-error";

/** A heading that takes the focus when its view opens, so a keyboard or screen reader is where the change is. */
export function FocusHeading({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <h2 ref={ref} tabIndex={-1} className={`text-lg font-semibold text-strong outline-none ${className ?? ""}`}>
      {children}
    </h2>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
      <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function Blockers({ items }: { items: string[] }) {
  return (
    <ul className="grid gap-1 text-sm text-foreground">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          {item}
        </li>
      ))}
    </ul>
  );
}

/**
 * Why, a confirmation where one is needed, and one button that says what it does. `seen` names what the person has
 * read: when it changes under them, the confirmation is taken back.
 */
export function DecisionForm({ action, variant = "primary", confirm, seen = "", guidance, onSubmit, onCancel, cancelLabel = "Go back" }: { action: string; variant?: ButtonVariant; confirm?: string; seen?: string; /** Also ask what to use instead. */ guidance?: boolean; onSubmit: (reason: string, guidance: string) => Promise<string | null>; onCancel?: () => void; cancelLabel?: string }) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [instead, setInstead] = useState("");
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ready = reason.trim().length >= 3 && (!guidance || instead.trim().length >= 3) && (!confirm || confirmed === seen);
  const changed = confirmed !== null && confirmed !== seen;
  return (
    <form
      className="grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!ready || working) return;
        setWorking(true);
        setProblem(null);
        try {
          const refused = await onSubmit(reason, instead);
          if (refused) {
            setProblem(refused);
            setConfirmed(null);
          }
        } catch (error) {
          setProblem(describeError(error, "That was not saved. Try again.").message);
        } finally {
          setWorking(false);
        }
      }}
    >
      {guidance ? (
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-instead`}>What to use instead</Label>
          <Textarea id={`${id}-instead`} rows={2} maxLength={300} value={instead} onChange={(event) => setInstead(event.target.value)} />
        </div>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-reason`}>Why</Label>
        <Textarea id={`${id}-reason`} rows={2} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} aria-describedby={`${id}-note`} />
        <p id={`${id}-note`} className="text-sm text-muted-foreground">
          Kept in the history, with your name.
        </p>
      </div>
      {confirm ? <ChoiceRow control={<Checkbox checked={confirmed === seen} onCheckedChange={(on) => setConfirmed(on === true ? seen : null)} />} label={confirm} /> : null}
      {changed ? <Problem>This changed while you were reading. Look at it again before you confirm.</Problem> : null}
      {problem ? <Problem>{problem}</Problem> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant={variant} loading={working} disabled={!ready || working}>
          {action}
        </Button>
        {onCancel ? (
          <Button variant="ghost" disabled={working} onClick={onCancel}>
            {cancelLabel}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
