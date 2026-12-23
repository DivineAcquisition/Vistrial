# Engineering OS: interface contracts

Design only. No code imports these and no generated file was touched. The examples were type-checked against
Vistrial's current types in a temporary file, then removed. A later phase that builds one puts it in code and
deletes it here.

## Shared parts

```ts
import type { Id } from "../convex/_generated/dataModel";
import type { ApprovalRequest as CurrentRequest } from "../convex/lib/approvals";
import type { Role } from "../convex/lib/roles";
import type { ApprovalStatus } from "../convex/lib/taskShapes";
import type { SkillModule } from "../convex/skills/types";

/** Where a record belongs. Never optional, so work for a client cannot pass for the organization's (G10). */
export type Scope = { workspaceId: Id<"workspaces">; owner: { kind: "organization" } | { kind: "client"; clientId: Id<"clients"> } };

/** What made it. `synthetic` is set by the fixture that wrote it, never worked out from a name. */
export type Provenance = { source: "person" | "run" | "crm" | "synthetic"; ref: string; at: number };

/** Every read answers with one of these. An empty list and a refused one are different answers. */
export type Loaded<T> =
  | { state: "loading" }
  | { state: "ready"; data: T }
  | { state: "empty"; words: string }
  | { state: "denied" }
  | { state: "error"; words: string; retry: boolean };
```

**Who sees what.** The server works out the scope from the signed-in member (`workspaceQuery` and the client guard);
none of these fields is ever accepted from a browser. A record the person may not see answers "Not found.", the
same as one that does not exist. Today's tables keep an optional `clientId`; `Scope` is how a function reads it back,
so the choice is written down each time.

**States every screen has**

| State | Shown as |
|---|---|
| Loading | A placeholder. No old content from another organization or client |
| Empty | What would be here, and the one thing to do next |
| Denied | "Not found." No name, count or hint |
| Error | What failed, and Try again when that can help |

Synthetic values below belong to **Meridian Advisory (fictional)**:

```ts
const workspaceId = "ws_northpeak" as Id<"workspaces">;
const clientId = "cl_meridian" as Id<"clients">;
const meridian: Scope = { workspaceId, owner: { kind: "client", clientId } };
const seeded: Provenance = { source: "synthetic", ref: "eos-fixture:v1", at: 0 };
```

## 1. AgentSummary

**As built in Phase 04** (`registry.md`): status is `active` or `planned`, the first group is `coordination`, ids are the
existing slugs where there is one, and a binding has a `basis` (owner, shared, proposed). Counts and archiving come later.

```ts
/** One role as a screen shows it. `status` is worked out from its bindings, never typed in. */
export type AgentSummary = {
  roleId: string; // Stable: "strategist"
  name: string; // One word
  group: "direction" | "growth" | "consulting" | "engineering";
  status: "operational" | "partial" | "planned" | "archived";
  /** The catalog agent whose history this role shows, when there is one: "growth-architect". */
  agentSlug: string | null;
  bindings: SkillBinding[];
  waiting: number;
  running: number;
};
```

Written by: nobody. It is worked out from the role registry (04), `workspaceAgents` and `agentRuns`.

```ts
export const strategist: AgentSummary = {
  roleId: "strategist", name: "Strategist", group: "growth", status: "operational", agentSlug: "growth-architect",
  bindings: [{ roleId: "strategist", skillSlug: "offer-intelligence", version: 1, state: "active", tools: ["oi.context", "oi.check", "oi.save"] }],
  waiting: 1, running: 0,
};
```

**Refused:** a person outside the organization asks for its roles. Answer: { state: "denied" }, from "Not found."
A Viewer sees the summary, with counts only for clients they may see.

## 2. SkillBinding

```ts
/** A role using a skill. The skill keeps its one owner; many roles may bind to it. */
export type SkillBinding = {
  roleId: string;
  skillSlug: SkillModule["slug"];
  /** Always exact. A run from before versions has none, and is shown without one. */
  version: number;
  state: "active" | "archived";
  tools: SkillModule["tools"];
};
```

Written by: a developer, in code. Archiving a role changes its binding, never the skill, so one role can be archived
while another keeps using the same skill:

```ts
export const researcher: SkillBinding = { roleId: "researcher", skillSlug: "market-intelligence", version: 1, state: "archived", tools: [] };
export const strategistToo: SkillBinding = { ...researcher, roleId: "strategist", state: "active" };
```

**Refused:** work is started through the archived `researcher` binding. The server refuses, names the archived role,
and starts nothing. The same skill through `strategist` still starts.

## 3. ApprovalRequest

```ts
/** Today's request, plus what makes a decision safe to read. */
export type ApprovalRequest = Omit<CurrentRequest, "workspaceId" | "clientId"> &
  Scope & {
    approvalId: Id<"approvals">;
    /** The exact thing decided. A later version needs a new approval. */
    subjectVersion: number;
    authorizes: string;
    ifWaiting: string;
    /** Null means it does not expire, said out loud. */
    expiresAt: number | null;
    status: ApprovalStatus | "superseded";
    provenance: Provenance;
    canDecide: boolean;
  };
```

Written by: the agent or person who asks. Decided by: an Owner or Admin, or the Owner alone where marked
(`requireDecider`). `canDecide` is only for the screen; the server checks again. `subjectVersion` and
`superseded` close G1 and G2 in phase 14.

```ts
export const release: ApprovalRequest = {
  ...meridian, approvalId: "ap_1" as Id<"approvals">, kind: "publish", subjectTable: "assets", subjectId: "as_1", subjectVersion: 2,
  summary: "Friday status report", authorizes: "Releasing version 2 to Meridian. Nothing else.", ifWaiting: "It stays a draft.",
  expiresAt: null, status: "waiting", requestedBy: "agent", provenance: seeded, canDecide: false,
};
```

**Refused:** a Member decides it: "Not allowed.", and it stays waiting. An Admin decides version 1 while version 2
exists: refused as superseded. A remembered preference is never a way to decide one.

## 4. SimulationTrace

```ts
/** One simulated case. It has no field that could hold a real recipient or provider id. */
export type SimulationTrace = Scope & {
  definitionId: string;
  definitionVersion: number;
  caseId: string;
  mode: "simulation";
  startedAt: number; // The simulated clock
  steps: { at: number; stepId: string; words: string }[];
  outcome: "finished" | "stopped" | "person";
  /** The step this case exists to test. */
  aimedAt: string;
  /** False means the case proved nothing, whatever `broken` says. */
  reachedAim: boolean;
  broken: string[];
  externalEffects: 0;
  provenance: Provenance;
};
```

Written by: the simulator only. It takes a definition and facts, and is given no database, network or key.
`reachedAim` is there because a case can pass without testing anything (`reuse.md`, 3.2).

```ts
export const denied: SimulationTrace = {
  ...meridian, definitionId: "status-report", definitionVersion: 1, caseId: "denied-approval", mode: "simulation", startedAt: 0,
  steps: [{ at: 0, stepId: "draft", words: "Would prepare the draft" }, { at: 1_800_000, stepId: "release", words: "A person said no, so nothing went." }],
  outcome: "person", aimedAt: "release", reachedAim: true, broken: [], externalEffects: 0, provenance: seeded,
};
```

**Refused:** a member of another client asks for this trace by its id: "Not found." A trace whose `mode` is not
`simulation` cannot be stored.

## 5. MetricSnapshot

```ts
export type MetricSnapshot = Scope & {
  metricId: string;
  definitionVersion: number;
  basis: "forecast" | "signed" | "cash" | "cost" | "estimate" | "count";
  unit: "cents" | "count" | "rate" | "hours";
  currency: string | null;
  window: { from: number; to: number } | null;
  /** When the source was last read. */
  asOf: number | null;
  provenance: Provenance;
} & (
    | { state: "measured"; value: number; denominator: number | null }
    | { state: "incomplete"; value: number; denominator: number | null; why: string }
    | { state: "not_set_up" | "unavailable" | "stale" | "restricted" | "failed"; value: null; denominator: null; why: string }
  );
```

Written by: nobody. It is computed when asked, from the source named in `reuse.md` 3.3. `restricted` carries
no value to the browser.

```ts
export const cash: MetricSnapshot = {
  ...meridian, metricId: "collected_cash", definitionVersion: 1, basis: "cash", unit: "cents", currency: "USD", window: null, asOf: null,
  provenance: seeded, state: "unavailable", value: null, denominator: null, why: "Vistrial keeps no record of payments.",
};
export const target: MetricSnapshot = {
  ...meridian, metricId: "capacity_target", definitionVersion: 1, basis: "estimate", unit: "cents", currency: "USD", window: null, asOf: 0,
  provenance: seeded, state: "measured", value: 5 * (5 - 1) * 35 * 52 * 100, denominator: null,
};
```

The target is $36,400 a year. It is an estimate; realized savings stay `unavailable` until measured.

**Refused:** a Member asks for cost: `state: "restricted"`, `value: null`. **Source outage:** the CRM read fails
halfway: `incomplete`, with the time of the last good read. Never zero:

```ts
export const refused: Loaded<AgentSummary> = { state: "denied" };
// @ts-expect-error A figure nobody can know has no value, not even zero.
export const wrong: MetricSnapshot = { ...cash, value: 0 };
// @ts-expect-error A record has to say whose it is.
export const ownerless: Scope = { workspaceId };
```
