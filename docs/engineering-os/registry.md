# Engineering OS: role registry

Phase 04. The 14 roles, the versioned skills each may use, and the check that decides who may see, ask for or run one.
**Twelve of the roles cannot run anywhere.** Being on this list permits nothing.

**Since then:** Phase 05 added states, sharing and transfer, a third example skill and two test doubles
(`agent-lifecycle.md`). The counts below are Phase 04's.

## 1. The decision

**Roles are a typed view in code over the existing catalog and skill modules.** They are not new catalog agents.

- `ensureAgents` (`convex/lib/agents.ts`) writes the catalog into shared tables that every organization reads, and
  deletes or retires what the catalog does not name (G12). New catalog agents would have appeared in every
  organization. A view writes nothing there, so nothing can leak and there is nothing to migrate.
- Strategist, Dealmaker and Marketer **are** the catalog agents `growth-architect`, `sales-conversion` and
  `campaign-execution`, read from it by slug.
- An existing skill's contract is read from its own module (`skillFor`): owner, tools and version cannot drift apart.

**Two additions are stored.** Both are additive, and neither needs a migration:

| Stored | Why |
|---|---|
| `agentRuns.skillVersion`, optional | A new run keeps the version it started on. Missing on older runs, and never filled in: theirs is not known |
| `engineeringOsGrants` | Whether one role may use one version of one skill in one **synthetic** workspace. It holds no tools or permissions, so a row can only narrow what the code allows |

## 2. The roles

Status is worked out: **active** needs a live catalog agent that owns a skill with a real run handler.

| Group | Role | Id | Status | Own skills | Built or finished in |
|---|---|---|---|---|---|
| Coordination | Director | `director` | Planned | Plan and delegate | 07 |
| Growth | Strategist | `growth-architect` | **Active** | 8 that run; Channel plan reserved | 19 |
| Growth | Researcher | `researcher` | Planned | Account research | 20 |
| Growth | Prospector | `prospector` | Planned | Draft outreach | 20 |
| Growth | Marketer | `campaign-execution` | Planned | Draft content | 21 |
| Growth | Dealmaker | `sales-conversion` | **Active** | 7 that run | 14 |
| Consulting | Analyst | `analyst` | Planned | Confirm discovery | 09 |
| Consulting | Advisor | `advisor` | Planned | Six, section 5 | 10 |
| Consulting | Architect | `architect` | Planned | Design a workflow | 11 to 12 |
| Consulting | Estimator | `estimator` | Planned | Estimate scope and margin | 13 |
| Engineering | Engineer | `engineer` | Planned | Prepare an implementation package | 16 |
| Engineering | Inspector | `inspector` | Planned | Review acceptance; the example | 17 |
| Engineering | Coordinator | `coordinator` | Planned | Track delivery | 15 |
| Engineering | Monitor | `monitor` | Planned | Review performance | 18 |

Four different things, often confused:

| | Count | Meaning |
|---|---|---|
| Registered roles | 14 | Defined here |
| Executable agents | 2 | Strategist and Dealmaker, in ordinary organizations, as before |
| Enabled in a synthetic workspace | 0 | No agent is linked or switched on, and the run path refuses these workspaces |
| Unchanged legacy agents | 7 | The catalog, including the two above |

### Existing to new

| Existing slug | Name | Here |
|---|---|---|
| `growth-architect` (was `sales`, still followed) | Strategist | The same id |
| `sales-conversion` | Dealmaker | The same id |
| `campaign-execution` | Marketer | The same id. **The brief's Creator is this role** |
| `activation` | Starter | Not a role. May overlap Coordinator |
| `retention` | Keeper | Not a role. May overlap Monitor |
| `expansion` | Expander | Not a role |
| `operations-intelligence` | Operator | Not a role. May overlap Monitor |

The last four stay in the catalog, still "planned", and are listed by `legacyOnly()`.

**Marketer and Creator are one role, called Marketer** (the owner's decision, 2026-12-23). It keeps the existing id, so
nothing that points at `campaign-execution` moves, and `creator` still finds it. It drafts. Running an approved campaign,
which Marketer was described as doing, is not built and would need its own permission.

## 3. Owning a skill is not permission to use it

| Binding | Count | Meaning | Can it run? |
|---|---|---|---|
| owner | 34 | The role's own skill: 15 that exist, 18 reserved, 1 example | Only if every check in section 4 passes |
| shared | 1 | Another role's skill, with its own tool list: Director on the example | The same |
| proposed | 7 | Written down for a later phase | **Never**, whatever is stored |

- A binding names one version. There is no "latest".
- A role uses the tools in **its own** binding. It never borrows the owner's.
- Proposed: Director on task proposer; Researcher on market intelligence, landing page teardown and industry trends;
  Marketer on creative production and landing page build; Monitor on growth diagnostics.

**What really runs.** In ordinary organizations, the same 15 skills as before, started from the same screens
(`STARTERS`, `contracts.ts`). In a synthetic workspace, only `example-report-count`, a sum with no effects that
Inspector owns and Director shares. Nothing on the page runs even that; tests do.

**A contract** has a slug, version, owner, input and output checks, tools, effects, an approval rule, a handler (or the
phase that will build one) and examples, some of which must be refused. The only effects are draft, record, proposal
and approval request. **There is no effect for sending, publishing or charging.**

For the 15 existing skills the input check is the run path's own (`startRunFor`). Each screen's fuller checks stay in
its own function. Their output is the run they start.

## 4. May it happen?

`eligibilityOf` (`eligibility.ts`) only reads. Three answers, each needing the one before:

| Answer | Needs |
|---|---|
| May look | Phase 03's boundary: backend, synthetic workspace, membership, two-step sign-in, staff role, open access grant |
| May ask | A known role, skill, exact version and binding; a tool in that binding, if one is named; an operator; a payload that fits, for **this** client |
| May run now | A handler; not merely proposed; its tools allowed; the grant on, or the agent on and under its day cap; the exact approval; not paused or halted |

- **Reason codes** go to operators: `planned`, `proposed_only`, `grant_disabled`, `version_unavailable`,
  `client_mismatch`, `approval_missing` and so on. A reader learns only that it is unavailable. Anyone else gets "Not found."
- **Approval** is of a digest of the workspace, client, role, skill, version and payload. Change any and there is no
  approval. The latest decision counts, and a used approval does not.
- **Retry.** `queueWork` makes a ticket and `mayRunWork` checks everything again. The ticket's version stays: if it is
  gone the work stops, and never moves to a newer one.
- **Ordinary runs** keep their version too, and stop with `skill_version_changed` if the code has moved on.
  Runs from before versions carry on as before.

**When to raise a skill's version:** when its prompt, steps, tools or checks change so that a run half done under the
old ones would be wrong to finish under the new. Runs open at that moment stop and must be started again. Contracts for
two versions of one *existing* skill at once need the old module kept; nothing does that yet.

## 5. Advisor, reserved

All six answer `planned`. No arithmetic, PDF, page or email exists. Phase 10 builds the first five and Phase 14 the last.

| Skill | What its checks already refuse |
|---|---|
| Extract assumptions | No evidence; a fact the model calls confirmed; an empty value not marked missing |
| Compare scenarios | An unapproved baseline; different horizons; a ramp longer than the horizon; a result called realized |
| Solve break-even | A horizon of nothing; "insufficient data" without saying what. A missing margin and a zero margin are both accepted, as different facts |
| Explain changes | Two different cases; versions the wrong way round |
| Prepare assessment | An unapproved case; any field for a margin, note or transcript |
| Request delivery approval | An unverified recipient; a bad content digest; no request key |

The last one only asks. **Delivery is a separate permission** (`approved-delivery`, reserved by name in `contracts.ts`)
that no contract can hold. Phase 14 must check again that the approval matches the asset version and digest, and use
`requestKey` so the same request twice is one delivery.

## 6. Files

| What | Where |
|---|---|
| Roles, bindings, lookup, soundness checks | `convex/lib/engineeringOs/registry.ts` |
| Contract type, existing skills, the example | `convex/lib/engineeringOs/contracts.ts` |
| Reserved contracts | `plannedContracts.ts`, `advisorContracts.ts`, beside it |
| Payload check | `validate.ts`, beside it |
| Eligibility, approval digest, tickets | `eligibility.ts`, beside it |
| Two queries: `registry`, `eligibility` | `convex/engineeringOs.ts` |
| The Roles section | `src/components/engineering-os/roles.tsx` |
| Tests | `convex/engineeringOsRegistry.test.ts`, `convex/loadOrder.test.ts` |

## 7. Check it yourself, without running an agent

1. Set up and sign in as in `isolation.md`, section 5. **If you seeded before this phase**, reset both examples and seed
   again: the fixtures have a new version, and seeding over an older one is refused.
2. Open Engineering OS. Under the example, **Roles** lists 14, two of them Active.
3. Open Advisor: six skills, each "Not built yet". Open Researcher: three say "Proposed. Not allowed yet".
4. Open Strategist: "The agent is off in this workspace". Open Inspector: the example is "Example, allowed here".
5. There is no button in this section. Go back to your own organization: the same seven agents, unchanged.

Without signing in: `npm run dev`, then `/dev/engineering-os`. That page is a drawing of the same screen with invented
data, so it proves the layout and not the permissions. For those, run
`npx vitest run convex/engineeringOsRegistry.test.ts`.

## 8. Before and after

| | Before | After |
|---|---|---|
| Catalog agents, departments, skills stored | 7, 4, 13 | 7, 4, 13, the same rows |
| Agents live | 2 | 2 |
| Agent switches and `firstOnAt`, after seeding again | | Identical |
| Grants after seeding twice, or three times at once | | 2 in each synthetic workspace |
| Synthetic records (Meridian, Harborline) | 11, 8 | 13, 10. Phase 05 makes them 18, 15 |

## 9. Gaps

- Nothing writes an approval of Engineering OS work yet: only the check exists.
- `ensureAgents` still reads at most 50 agents and 100 skills (G12). The catalog has 7 and 13, and this phase adds none.
- A run's version is stored but not shown on a screen.
- Starter, Keeper and Operator may still overlap new roles. That needs the owner's decision before they are archived.

## 10. Undoing it

- **Before it is deployed:** revert the commit. Where grants were seeded, reset both examples first.
- **After it is deployed:** revert the code but **keep the two schema additions**. New runs will hold `skillVersion`, and
  Convex refuses a schema that its stored rows do not fit. Left there unused, both are harmless.

## 11. For Phase 05

- Archive a role by changing its bindings or grants. Never the skill, its owner, or a catalog row.
- Ask `eligibilityOf`; do not write a second check. A new write needs `syntheticToo: true` and a place in the sweep test.
- Keep passing: `engineeringOsRegistry`, `engineeringOs`, `engineeringOs.baseline` and `loadOrder` tests.
