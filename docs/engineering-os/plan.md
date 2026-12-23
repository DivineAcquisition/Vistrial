# Engineering OS: plan

Written in Phase 01 from `inventory.md`. Gap numbers (G1 to G12) are defined there. "Proposed" means a later
phase may build it; nothing in the proposed column exists today.

## 1. Architecture: today and proposed

| Area | Today | Proposed | How it is added |
|---|---|---|---|
| Roles | 7 catalog agents, 2 live, 1 owner per skill | 14 roles in 4 groups (Director, Growth, Consulting, Engineering) | A separate role registry in code that points at existing agents and skills. The 7 agent slugs stay |
| Skills | 15 product modules, unversioned | Many versioned skills per role | A version on each skill, saved on each run. Old runs have none, and are not given one |
| Run engine | `startRunFor`, caps, pause, audit, idempotent steps | The same | Reuse. No second engine |
| Routing | Pattern matching among three Strategist skills; a separate Dealmaker chat | Director routes to any role, shows its plan, asks when unsure | Reads the registry, starts work through `startRunFor`. Existing chats stay |
| Client work | A `researchProjects` row per run; an optional `clientId` | An engagement record linking discovery, proposal, delivery and results | A new table. `proposals.projectId` keeps pointing at `researchProjects` |
| Approvals | One queue, one decision, by an Owner or Admin | The same, bound to an exact version | Extend `approvals` and `proposals`; do not replace them |
| Proposals | Written from a call, approved, shared by link, accepted by typed name | Approved commercial terms, exact version, revocable link | Extend `proposalPage` (G1, G2, G3) |
| Engineering work | None | Specs, code tasks, inspection, rollout, monitoring | New modules, simulation first |
| Interface | One rail: 4 departments, 7 agents | A workspace shell with the roles | Behind a flag, reusing the current components |
| Data | Convex | Convex | No change |

**Material decisions made here**

1. **The role registry is separate from `convex/catalog.ts`.** The catalog drives the rail, each organization's
   on/off links and the marketing pages, and its sync retires what it does not name (G12). Adding 12 roles
   there would create agents in every organization.
2. **A role is a view over skills, not a new owner.** A skill keeps its one `agentSlug`, because runs, caps and
   day counters are keyed by it.
3. **A role is shown as operational only if it has a runnable skill.** Others are shown as planned, or not at all.

## 2. Role-to-skill matrix

"Has today" lists only modules that exist and are tested. Status is what could honestly be shown now.

| Group | Role | Has today | Still needed | Status now | Phase |
|---|---|---|---|---|---|
| — | Director | `task-proposer` (weekly plan). Two chat routers are partial precedents | Routing over the registry, context hand-off, refusal when unsure | Partial | 07 |
| Growth | Strategist | `offer-intelligence`, `growth-diagnostics` | Channel strategy (`campaign-strategy` has no module) | Operational, without channels | 19 |
| Growth | Researcher | `market-intelligence`, `landing-page-teardown`, `industry-trends` | Research for a client engagement | Operational | 20 |
| Growth | Creator | `creative-production`, `landing-page-build` | Content beyond ads; client brand checks | Operational for ads | 21 |
| Growth | Prospector | None. `follow-up-engine` works existing CRM deals, not new prospects | Everything | Not built | 20 |
| Growth | Dealmaker | `pipeline-forensics`, `conversation-intelligence`, `deal-briefing`, `follow-up-engine`, `objection-playbook`, `proposal-architect`, `playbook-study` | Commercial terms, version binding, revocation | Operational, with G1 to G3 | 14 |
| Consulting | Analyst | None. `conversation-intelligence` reviews a sales call, not a client's process | Discovery and process analysis | Not built | 09 |
| Consulting | Advisor | None. `growth-diagnostics` advises on our own growth, from our own data | Options and recommendation for a client | Not built | 10 |
| Consulting | Architect | None. `funnel-architect` has no module and is about funnels | Solution design | Not built | 11, 12 |
| Consulting | Estimator | None | Hours, cost, price and margin | Not built | 13 |
| Engineering | Engineer | None | Build tasks from an approved design | Not built | 16 |
| Engineering | Inspector | Per-skill checks exist, but review only that skill's own draft | Independent review of built work | Not built | 17 |
| Engineering | Coordinator | None. `agentTasks` and commitments are reusable records | Delivery plan and hand-offs | Not built | 15 |
| Engineering | Monitor | None. Briefing alerts and the scorecard watch our own accounts | Monitoring of delivered work | Not built | 18 |

Counted plainly: **4 roles can do real work today** (Strategist, Researcher, Creator, Dealmaker), **1 is
partial** (Director) and **9 are not built**. Where a name resembles an existing skill (Architect and
funnel-architect, Monitor and Briefing alerts), the skill does something else.

Every one of the fifteen product modules appears once above. None is dropped.

## 3. Baseline

Run on 2026-12-22 at `80881af`, before any file was added. Node v22.24.0 and npm 10.9.9 here; CI uses Node 20.
Every command ran with `CONVEX_DEPLOY_KEY` removed. The versions are those in the lockfile: Next.js 16.4.2,
React 19.2.8, Convex 1.47.0, Vitest 4.1.11.

| Command | Outcome |
|---|---|
| `npm ci` | Passed; worktree unchanged |
| `npm test` (run as two halves in parallel) | Passed: 156 files, 1,239 tests |
| `npm run lint` | Passed: 0 errors, 11 warnings |
| `npm run typecheck` | Passed |
| `npm run build` | Passed, but every other run stops when an AI coding agent runs it. See below |
| `npm run assert:no-secrets` | Passed: 263 client files scanned |
| `npm audit --omit=dev --audit-level=high` | **Failed: 5 vulnerabilities, 3 high.** CI runs this before the tests, so CI would stop here |

**The build.** Six runs here alternated: exit 1, then exit 0. Every failure is `SecurityFatalError`, raised after
all routes had compiled. It is not a fault in the app. The installed Next.js stops a build when it detects an AI
coding agent and the version has a known advisory, then lets one retry through
(`node_modules/next/dist/lib/upgrade/nudge.js`). From that code, a person's build or CI without an agent does
not stop; that was read, not run. The stopped run also prints instructions for the agent, including an upgrade
command. They were not followed: upgrading is outside this phase and is the owner's decision.

**The audit.** It was failing before this phase and was left alone.

| Package | Severity | Fix npm offers |
|---|---|---|
| `convex` (up to 1.51.1) | High | 1.52.0, outside the declared range |
| `ws`, through `convex` | High | With `convex` |
| `papaparse` (below 5.7.1) | High | Within range. It parses files people upload |
| `next` (16.0.0 to 16.4.4) | Moderate, 7 advisories | 16.5.3, outside the declared range |
| `semver`, through `sharp` | Moderate | Within range |

**Blocked, not failed**

| Check | Why |
|---|---|
| Any run with a real model, CRM, email or calendar | Forbidden in this phase |
| What production runs, its settings and data | Needs a deployment; not contacted |
| The app in a browser, signed in | Needs a development Convex deployment and Clerk keys. Phase 03 sets these up |

## 4. Migration risks

| Risk | Why it is real here | What to do |
|---|---|---|
| Client work filed as the organization's | A missing `clientId` is valid and means "ours", so a forgotten one is silent. It has happened (G10) | Fix G10 before client work. In new tables make the scope explicit, and refuse a missing one |
| New client tables outside the guard | Happened five times (G5) | Add a test that fails when a table has a `clientId` and is not in `GUARDED` or on a named list of exceptions |
| Roles added to the catalog by hand disappear | The sync deletes and retires (G12) | Keep roles in their own registry |
| Renaming a skill or agent | Runs, caps, counters, assets and tasks store the slug | Never rename. Add an alias, as `RENAMED_AGENTS` does |
| The lead accepts something nobody approved | G1 and G2 | Fix in 14, before the $10,000 example is used in a proposal |
| Hidden work started through `runs.start` | G9 and G11 | In 04, decide which skills may be started there |
| Rehearsal spends or sends | The weekly plan is on by default; other crons email and resend charges | 03: a development deployment with no provider keys, and crons off by default |
| Changing how declining works | G4 may be intended | Ask the owner before changing permission |
| Two histories for one proposal | Proposals point at `researchProjects` | Add an engagement id beside `projectId`. Do not repurpose it |
| Deploying with the dependency findings open | The audit fails now | A separate, reviewed dependency update |

**Suggested order.** G10 is a present client-privacy defect, not a missing feature. It is small and should be
fixed before Phase 08, ideally before anything else. G1 is next: it affects any proposal edited after sharing.

## 5. Rollback

| Change | Undo | Data effect |
|---|---|---|
| This phase: one test file and three documents | Revert the commit, or delete the `rebuild/engineering-os` branch | None |
| 03 flag | Turn it off | None |
| 04 role registry | Stop reading it. Catalog and skills are untouched | None if it is code only |
| 04 skill version on runs | Leave the optional field unused | Old rows stay valid |
| 05 archive and restore | Restore from the archive state. Never delete rows | State only |
| 06, 07, 23 shell, Director, workspace | Flag off: the current rail and chats return | Conversations stay |
| 08 engagement record | Hide it. Existing records do not depend on it | New rows remain, unused |
| 09 to 13, 15 to 18 new roles | Mark the role planned; its runs stop starting | Drafts stay readable |
| 14 proposal versions and revocation | Only before the first acceptance under the new rules. After that, keep the new fields and roll forward | **One way once a lead has accepted** |
| 19 to 22 growth | Set the skill back to coming soon | Drafts stay |

Rule for every phase: additive schema first, optional fields, no destructive migration, and the tests in
`convex/engineeringOs.baseline.test.ts` still pass unless the phase changes one on purpose.
