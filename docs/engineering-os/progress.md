# Engineering OS: progress

Each phase adds a section. Earlier sections are not rewritten.

## Phase 01: foundation audit and capability preservation

**Status: complete.** Documentation and tests only. No app behaviour, schema, permission or deployment changed.

| | |
|---|---|
| Remote | `https://github.com/DivineAcquisition/Vistrial` |
| Branch at start | `claude/cool-volta-xv6ble`, clean, no local changes |
| Starting SHA | `80881af38cd842af25584592bdbaa5cbac0b3fe6`, the same as `main` |
| Working branch | `rebuild/engineering-os`, created locally from that SHA. **Not pushed** |
| Package manager | npm, from `package-lock.json` |
| Instructions followed | Root `AGENTS.md` (through `CLAUDE.md`). There are no nested ones |

`AGENTS.md` asks for the installed Next.js guide to be read before writing code. No Next.js code was written.

**Changed paths**, all new:

- `docs/engineering-os/inventory.md`
- `docs/engineering-os/plan.md`
- `docs/engineering-os/progress.md`
- `convex/engineeringOs.baseline.test.ts`

**Results.** The baseline before the change is in `plan.md`, section 3. After it:

| Command | Outcome |
|---|---|
| `npm test` (two halves in parallel) | Passed: 157 files, 1,256 tests. That is the baseline plus one file and 17 tests |
| `npm run lint` | Passed: 0 errors, the same 11 warnings |
| `npm run typecheck` | Passed |
| `npm run build` | Passed (3 of 6 runs in this phase; the others are the agent-only stop explained in `plan.md`, section 3) |
| `npm run assert:no-secrets` | Passed |
| `npm audit` | Not repeated; no dependency changed. It still fails as in the baseline |

**What was proven**

- Strategy output can be reached: chat → plan → run → channel-tagged offer analysis → Admin approval.
- Proposal review can be reached: call review → proposal → Admin approval → share → acceptance.
- A Member cannot read or change another client's call notes, reviews, proposals, briefs or objection runs
  through any function that takes their ids.

**What was not**

- A channel strategy does not exist (G7).
- Nothing ran against a real model, provider or deployment. Production was not inspected.

**Manual verification.** None in a browser: there is no development deployment or sign-in here, and no
screen changed.

**Rollback.** Revert the commit. No data was touched.

**Remaining gaps.** G1 to G12 in `inventory.md`, section 8. Fix first: G10 (a client's offer filed as the
organization's) and G1 (the lead sees the first wording, not the approved one). The dependency audit fails.

**Next.** Phase 02, only when asked.

## Phase 02: Selestial component audit and transfer plan

**Status: complete.** Documentation only. Nothing was copied from Selestial and no app file changed.

| | |
|---|---|
| Phase 01 evidence | Checked first: all four files are in the starting commit `f9d74ec`, clean worktree, `main` still `80881af`. Nothing had to be rebuilt |
| Selestial-AI | `b3c5adee65ed160194a1dc7a85a61a4726bf6cf3`, cloned outside this repository and made read-only. Its worktree is unchanged |
| Added | `reuse.md`, `interface-contracts.md`, `transfer-order.md`, this section |

**Proof**

| Check | Result |
|---|---|
| Every cited path, line and symbol against the pinned commits | 66 citations, 0 wrong |
| Contract examples against Vistrial's types | Compile; the two that must fail do |
| Which screens reach each candidate | Worked out from imports |
| Selestial's pure tests on Vistrial's versions, in a scratch copy | 124 pass. One screen suite could not load: the copy left out its fixture |
| The engine with a Meridian catalogue | Duplicate, missing deadline, denied and unanswered approval behave as asked. 0 messages, 0 network requests |
| Vistrial's Strategist and Briefing stories at 390 and 1440 | Rendered, no sideways scrolling |
| Lint, tests, build | Not run at the time, as documentation only. **That was wrong:** `src/lib/architecture.test.ts` also reads `docs/`, and two of these files broke it. Found and fixed in Phase 03 |

**Blocked**

- **L1:** copying any Selestial file waits for the owner's written word on its licence. Phases 03 to 05 copy nothing.
- Selestial's screens were not run, so conclusions about their look are from source only.

**For Phase 03.** Build batch A in `transfer-order.md`. Checks it, or the phase named, must prove:

- [ ] Flag off: the Phase 01 baseline tests pass unchanged (03)
- [ ] Two clients: neither sees the other's synthetic records (03)
- [ ] One archived role shares a skill with an active role, and only the archived one stops (04, 05)
- [ ] A simulation sends nothing, and every case reaches the step it is about (12)
- [ ] A dashboard source goes down: the figure says so and never shows zero (23)

## Phase 03: rebuild boundary and development isolation

**Status: complete in code and tests. The signed-in check on the shared development deployment is pending.**
Read `isolation.md` first.

| | |
|---|---|
| Started from | `1b38c8b`, clean, on `rebuild/engineering-os`. **Not pushed, nothing deployed** |
| Next.js guides read | Server and client components, environment variables, `notFound`, `connection` |
| Selestial | Nothing copied |

**Changed paths**

- New: `convex/engineeringOs.ts`, `convex/engineeringOsFixtures.ts`, `convex/lib/engineeringOs/`,
  `src/lib/engineering-os/`, `src/components/engineering-os/`, `src/app/(product)/app/engineering-os/`,
  `src/app/dev/engineering-os/`, `docs/engineering-os/isolation.md`, and their tests
- Changed, each only for a synthetic workspace: `convex/lib/access.ts`, `convex/access.ts`, `convex/lib/builders.ts`,
  `convex/lib/clientGuard.ts`, `convex/organizations.ts`, `convex/runs.ts`, `convex/briefing.ts`
- `convex/schema.ts`: one optional field and one table. `convex/_generated/api.d.ts`: written by `convex dev`, not by hand
- Drawn only when switched on: `src/app/(product)/app/layout.tsx`, `src/components/shell/journey-sidebar.tsx`

**Results**

| Command | Outcome |
|---|---|
| `npm test` (two halves in parallel) | Passed: 161 files, 1,293 tests, 37 of them new |
| `convex/engineeringOs.baseline.test.ts` | 17 pass, file unchanged since Phase 01 |
| `npm run lint` | Passed: 0 errors, the same 11 warnings |
| `npm run typecheck` | Passed |
| `npm run build` | Passed. The run before it hit the agent-only stop described in `plan.md`, section 3 |
| `npm run assert:no-secrets` | Passed. The public files hold none of the invented data and neither setting |
| `npm audit` | Not repeated; no dependency changed. Still failing as in the baseline |

**Checked by hand**, on a Convex backend running only on this machine and a real browser: `isolation.md`, section 7.
The page was looked at from its story at 390 and 1440, light and dark, with no sideways scrolling.

**What the checks found and fixed**

- An Owner could still export or restore a synthetic workspace. The sweep test caught it.
- The page and the sidebar row crashed in a real browser. Tests that only draw the page had passed.
- Two Phase 02 documents broke an existing test.

**Blocked or pending**

- Clerk sign-in on the shared development deployment. It needs a person (`isolation.md`, section 5).
- With no settings at all, every `/app` page fails with an error page. That was so before this phase.

**Rollback.** Turn the setting off, or revert the commit. No existing row is changed.

**Next: Phase 04**, only when asked. What it must reuse is in `isolation.md`, section 8. G10 and G1 from Phase 01 are
still open, and G9 and G11 are for Phase 04 to decide.

## Fixes after Phase 03

Asked for by the owner: fix what stops the recent work from going out. Not a numbered phase; Phase 04 is not started.

**What blocked a release**

| Blocker | Fix |
|---|---|
| CI's dependency audit failed: 5 high, 2 moderate, 1 low | `next` 16.4.6, `convex` 1.51.2, `papaparse` 5.7.2, `htmlparser2` 12.0.0, and updates inside `hono`, `semver` and `ws`. **0 vulnerabilities** |
| That Convex version needs Node 22; CI used 20 | CI uses 22. Vercel already uses 24 |
| Next.js stopped every other build made by an AI agent | Gone with the update |
| Every `/app` page failed on a server without settings | One plain page says it is not connected |

**What was wrong in the product**

| | Was | Now |
|---|---|---|
| G10 | Analysing a client's offer filed the run and the offer as the organization's own | Both stay with the client |
| New | An agent's question about a client saved the answer as a fact about the organization | The answer stays on the client's run (`agentRuns.clientAnswers`) |
| New | A client's run read the organization's own offer, channels, market and area as the client's | It reads only what was said about that client |
| New | One client's approved research could feed another client's offer analysis, or the organization's | Each reads only its own (`convex/lib/approvedReports.ts`) |
| G1 | After an edit, a lead's page showed the first price, not the approved one | An edited proposal's page closes, and the team is told to ask for a new one |
| G2 | Acceptance did not record a version | `proposals.acceptedVersion` |
| G5 | Five Dealmaker tables were outside the client guard | Inside it |
| G9, G11 | A Member could start hidden work, and the organization's work after being switched off from it | Both answer "Not found." |
| G6, G7 | Two kinds of asset could not be filtered; "90-day marketing channel plan" went to a diagnosis | Both can; the chat asks |

**What people will notice.** A client's offer analysis now needs an approved market report **for that client**.

**Results**, from a clean `npm ci`: audit 0 vulnerabilities; lint 0 errors, 11 warnings as before; typecheck passed;
162 files and 1,296 tests passed; build passed first time; no secrets in the public files. In
`engineeringOs.baseline.test.ts` the "Gap" tests for the rows above now prove the fix; the rest are unchanged.

**Not done here**

- **Facts already saved.** Clients' offers filed as the organization's before this fix are still there. Someone with
  access should check "What Vistrial knows" for a client's offer and remove it.
- G4: whether a Member may decline is the owner's decision.
- G3, the rest of G7, and G8 are features of Phases 14, 19 and 04.

**Data.** Two optional fields, no migration. **Rollback:** revert the commit.

## Phase 04: role registry and versioned skill permissions

**Status: ready**, in isolation. Fourteen roles are registered. Two of them run, in ordinary organizations, exactly as
before. No agent was switched on. Full record: `registry.md`.

**Added**

- `convex/lib/engineeringOs/`: `registry.ts`, `contracts.ts`, `plannedContracts.ts`, `advisorContracts.ts`,
  `eligibility.ts`, `validate.ts`
- Two guarded queries in `convex/engineeringOs.ts`: `registry` and `eligibility`. No new mutation or action
- Table `engineeringOsGrants` and optional field `agentRuns.skillVersion`
- A Roles section on the Engineering OS page (`src/components/engineering-os/roles.tsx`)
- `convex/engineeringOsRegistry.test.ts`, `convex/loadOrder.test.ts`

**Changed in the ordinary product**

- Every skill module has `version: 1`, and a new run keeps it. Prompts, steps and tools are untouched.
- An open run stops, with a plain message, if its version is gone. It cannot happen until a version is raised.
- `convex/runs.ts` reads its table of tools when a tool runs, not when the file loads (below).

**What the checks found and fixed**

- **A hidden import cycle, older than this phase.** The skills and `runs.ts` import each other. If the skills load
  first, `runs.ts` was missing tools, silently in Convex's bundle and as a crash in Next.js. Today's functions load in
  the safe order, so no live fault is known. The first version of its test passed on the broken code too; the test now
  in place was seen to fail on it.
- The check could have said yes to a real skill shared with another role in a synthetic workspace. The run path would
  still have refused. Closed before anything used it.

**The nine checks asked for**, all in `engineeringOsRegistry.test.ts` unless named:

| | Result |
|---|---|
| 1. Off: nothing changes | Pass, with `engineeringOs.baseline.test.ts`: 7 agents, 4 departments, planning, call review, proposal approval |
| 2. On: 14 unique roles, no id lost | Pass |
| 3. Seed twice, and three at once | Pass: same ids, switches and `firstOnAt`; 2 grants a workspace |
| 4. Rows from before | Pass: an old agent row and a historical run still open, with no version invented |
| 5. Bad requests fail closed | Pass: 14 unsound registries, 11 bad requests, 3 that may be asked for but not run |
| 6. One shared skill, one binding off | Pass, both ways round |
| 7. Other workspace or client, revoked person, switch off | Pass |
| 8. Approval of version 1 for version 2; retry after revocation; Advisor | Pass: all refused, all six reserved |
| 9. No outside effects; no list limits | Pass: every test fails on any network call; 300 extra rows change nothing |

**Commands and results**

| Command | Result |
|---|---|
| `npx vitest run` (in two halves) | 164 files, 1,358 tests, all pass. Before: 162 and 1,296 |
| `npm run lint` | 0 errors, 11 warnings, as before |
| `npm run typecheck` | Pass |
| `npm run build` | Pass |
| `npm run assert:no-secrets` | Pass, 262 files |

**Checked by hand**, on a Convex backend running only on this machine: fixtures seeded in Phase 03 were refused, reset
and seeded again; the page drew 14 roles from live queries, opened by keyboard, and cleared when the workspace changed.
Its story was looked at at 390 and 1440, light and dark, with no sideways scrolling. Generated types came from that
backend; nothing was deployed.

**Blocked or pending**

- Clerk sign-in on the shared development deployment still needs a person (`isolation.md`, section 5).
- Selestial: nothing was taken in this phase.

**Rollback.** Before a deployment, revert the commit. After one, keep the two schema additions (`registry.md`, section
10). The same is true of the optional fields added in "Fixes after Phase 03".

**Since decided:** Marketer and Creator are one role, called Marketer, on the existing id (`registry.md`, section 2).

## Phase 05: Agents & Skills library, archive, restore and skill transfer

**Status: ready in isolation, partial in reach.** Everything asked for works in the synthetic workspace. The guard also
covers the product's own paths, but no control for real organizations is opened, on purpose. No real agent was archived,
activated or reassigned. Full record: `agent-lifecycle.md`.

**Decided by the owner first:** Marketer and Creator are one role, called Marketer, on the existing id. Prompt 05 says
Creator; read Marketer.

**Added**

- `convex/lib/agentLifecycle.ts`: the guard, read by every path that does an agent's work
- `convex/lib/engineeringOs/`: `lifecycle.ts`, `transfers.ts`, `operations.ts`, `channelPlan.ts`, `testDoubles.ts`,
  `tickets.ts`, `digest.ts`
- `convex/engineeringOsLibrary.ts` (6 queries, 9 requests) and `convex/engineeringOsWork.ts` (internal, pretend filing)
- Tables `agentLifecycles`, `engineeringOsOwners`, `engineeringOsWork`, `engineeringOsTriggers`,
  `engineeringOsTransfers`, `engineeringOsEvents`; optional fields `agentRuns.lifecycle`, `creativeImages.askedAt`,
  `engineeringOsGrants.transferId`
- `/app/engineering-os/library`, `src/components/engineering-os/library/`, and a story at `/dev/engineering-os/library`
- `agentLifecycle.test.ts`, `engineeringOsLibrary.test.ts`, `library.test.tsx`, and an archive check in ten existing suites

**Changed in the ordinary product.** One extra read where agent work starts, continues or takes effect. With no row, which
is every organization today, nothing behaves differently: every earlier test passes unchanged in what it expects.

**What the checks found and fixed**

- **An archive could be held up by the work it was stopping.** All tests passed; only real simultaneous requests showed
  it. All 96 jobs in eight bursts finished before the archive landed. The archive no longer reads the queue: the
  same bursts now have every job refused, blocked or kept as history, and none filed.
- Before that, any job finishing made the preview out of date, so a busy agent could not be archived at all.
- Extra evidence was labelled "Missing", and fields were shown in alphabetical order.

**Commands and results**

| Command | Result |
|---|---|
| `npx vitest run` (in two halves) | 167 files, 1,444 tests, all pass. Before: 164 and 1,358 |
| `npm run lint` | 0 errors, 11 warnings, as before |
| `npm run typecheck` | Pass |
| `npm run build` | Pass |
| `npm run assert:no-secrets` | Pass, 268 files |

**What was asked to be proved**

| | Result |
|---|---|
| All 20 changes of state, repeats, old confirmations, denied people, a second workspace | Pass |
| Archive against queue, claim, retry, delegation, schedule, filing; late answer; interrupted tidying | Pass, in both orders |
| Restore, review, active again: old jobs stay stopped, new ones run, others unaffected | Pass |
| Share, transfer, failed comparison, failure halfway, two at once, give back, refused give back | Pass |
| Eight clicks counted as eight conversations | Refused, though the shape is right |
| Owner archived, the other agent still works | Pass |
| Strategist planning, Dealmaker approvals, Advisor reserved, 14 roles, switched off | Pass, with the Phase 01 to 04 tests |
| No outside calls | Every new test fails on any network call |

**Checked by hand**, on a Convex backend running only on this machine and a real browser: the whole walkthrough, at 1440
and 390, light and dark, by keyboard, with no page errors or sideways scrolling. The focus returns to the row, or to the
heading when the row has gone. Generated types came from that backend. Nothing was deployed.

**Blocked or pending**

- Clerk sign-in on the shared development deployment still needs a person (`isolation.md`, section 5).
- The session's opening conversation (`intake.load`) is guarded, but that one check has no test of its own.

**Rollback:** `agent-lifecycle.md`, section 6. Once any agent is archived, keep the guard.

**Next: Phase 06**, only when asked. It is ready to start. Copying anything from Selestial still needs the owner's written
OK on its licence (`reuse.md`).

## Release of Phases 01 to 05

At the owner's request, PR #366 was merged into `main` on 2026-12-23 and released to production. CI and the preview had
passed on exactly those commits. The sites answered and no runtime error had been recorded when this was written, about half an hour later. Engineering OS
stays off there.

## Phase 06: interface foundation and shared agent workspace

**Status: ready**, where Engineering OS is switched on. Production's layout is unchanged. Full record:
`interface-foundation.md`.

**Added**

- `src/lib/shell/navigation.ts`: one typed list of where everything is
- `src/components/workspace-shell/`: sidebar, narrow rail, phone drawer, top bar and tokens
- Addresses for agents, skills, results and transfers under `/app/engineering-os/library`
- `src/components/engineering-os/library/`: `provider`, `filters`, `item`, `back-link`; one layout for every agent
- `src/components/engineering-os/present/`: figure, comparison, evidence, timeline, and checked blocks
- Stories: `/dev/engineering-os/shell` and `/dev/engineering-os/visuals`

**Changed**

- `ProductShell` draws the new shell when the server's switch is on, and the older one, untouched, when it is off
- The library's queries also give a client's name, an agent's next phase and its own pages. No table, field, permission
  or approval changed

**What the checks found and fixed**

- An archived agent still offered "Run the example". The server refused it; the button is now offered only when it works.
- Status words and unchosen tabs were 2.9 and 3.0 to 1. They pass 4.5 now, in this shell.
- Filter menus filled the page's width, and an agent's state sat under its arrow.
- A mistyped address for a result was a fault. It is now "Not found."

**Commands and results**

| Command | Result |
|---|---|
| `npx vitest run` (in two halves) | 171 files, 1,473 tests, all pass. Before: 167 and 1,444 |
| `npm run lint` | 0 errors, 11 warnings, as before |
| `npm run typecheck` | Pass |
| `npm run build` | Pass |
| `npm run assert:no-secrets` | Pass, 271 files |

**Checked in a browser**, on real addresses against a backend on this machine only, with an invented sign-in:

| | Result |
|---|---|
| Strategist, its last channel plan, and back | Same filters, search, scroll and row |
| Manager reads what an archive would stop, and leaves | Nothing committed |
| Reader | Told why; no buttons, reason codes or tool names |
| Another workspace, a stranger, a mistyped address | "Not found.", nothing shown |
| Changing workspace | Old content gone at once |
| 29 links | 28 open with one current place. Settings needs Clerk, which that copy did not have |
| 390, 768, 1440, and 200% zoom | No sideways scrolling |
| Keyboard | Skip link first; drawer keeps and returns the focus; Escape closes |
| A failed query | Says so, and *Try again* brings the list |
| Subscriptions | 8 open on the library with a panel, none twice |
| Switch off | The older sidebar, and nothing of the new shell |
| Console | No errors or hydration warnings |

**Only previewed:** a result made entirely of blocks, in its story.

**Blocked or pending**

- A real sign-in through Clerk on the shared development deployment (`isolation.md`, section 5).
- Copying from Selestial needs the owner's written word on its licence. Nothing in this phase needed it.

**Rollback:** turn the switch off, or revert the commit.

**Next: Phase 07 can start.** The registry, the permission check, the lifecycle guard and a place to show Director exist and
are tested. Director has no code yet, and must go through `eligibilityOf` and the ticket checks for every step it hands on.

## The new layout for the Vistrial team, in the live app

Asked for by the owner, who could not see any of the work: keep it internal, and show it to the team. Not a numbered phase.

- `organizations.mine` also says whether the person is on the Vistrial team. It chooses a layout and gives no access
- `src/components/shell/layout-choice.tsx`, with a way back to the older layout for the team
- Engineering OS itself, and Agents & Skills, stay off in production

**Checked** in a browser against a backend on this machine, in ordinary organizations: a team member gets the new layout on
14 pages, nothing asks about Engineering OS, and going back lasts through a refresh. A customer gets the older layout and is
offered no switch. 172 files, 1,481 tests, lint, types, build and the secret scan pass.

**Not checked:** Settings inside the new layout, which needs a real Clerk sign-in. *Use the older layout* is the way round it.

**To use it, a person must be enrolled** on the deployment they sign in to: `staffAdmin:enroll`, run by someone with access to
it. The team's own area also needs two-factor sign-in.

## Engineering OS moves to admin.vistrial.io

The owner's decision, after weighing the app, a new address and admin. Not a numbered phase. See `address.md`.

- `/app/engineering-os/...` became `/admin/os/...`. The old addresses are gone; they only ever opened in development
- Its own frame and list of pages. The customer app's list has nothing of it, only a link for the team where it is on
- A person opens a workspace from the page itself, with a reason and an end. Before, they pasted an id on the admin desk
- `staff.engineeringOsDesk` and `staff.openEngineeringOs` added. No table, field, role or generated file changed
- Changed with it: outside the team, nobody gets the new layout in development any more, as in production

**Checked** in a browser against a backend on this machine, with an invented sign-in: the app's link, the admin desk,
opening with and without a proper reason, the example, the library, an agent, a result, refresh and Back; 390, 768 and
1440 px; a customer is refused and shown nothing; switched off, the desk says so and the app has no link.
173 files, 1,489 tests, lint, types, build and the secret scan pass. The production build answers 404 for these pages.

**Not checked:** a real Clerk sign-in with a second factor. That needs a person (`isolation.md`, section 5).

**Rollback:** revert the commit. No data to undo.

## Phase 07: Director and controlled delegation

**Done**, as a simulation. See `director.md`. Started from `c072ca8` on `rebuild/engineering-os`, clean. Phases 03 to 06 were
checked in code first: the switch and grant (`access.ts`), exact versions (`registry.ts`), archive guards
(`agentLifecycle.ts`), one-time operations (`operations.ts`) and the shell are all there and were reused.

- A typed planner with one tested template, a checked graph, durable runs, a unit ledger and a brief made from its sources
- New: `convex/engineeringOsDirector.ts`, `convex/lib/engineeringOs/director/`, `src/components/engineering-os/director/`, a page
  for each plan, and stories. `convex/_generated/api.d.ts` was written by Convex, not by hand
- Four tables added: sources, plans, runs, attempts. The examples are version 4, so **reset and seed them again**
- **Support staff no longer see Engineering OS at all**, at the owner's word. They keep the admin desk

| Command | Result |
|---|---|
| `npm test`, in two halves | 175 files, 1,562 tests pass |
| `npm run typecheck`, `npm run lint` | Pass. 0 errors, 11 warnings, as before |
| `npm run build`, `npm run assert:no-secrets` | Pass. 273 files scanned |

**Checked in a browser** against a backend on this machine, with an invented sign-in: no client chosen, a request it cannot do,
the plan, the start, the failure, a reload, the retry by keyboard, the brief, a source opened and closed, 6 units, a cancel, a
revision, and another person opening the address. 390, 768 and 1440 px. No console errors.

**Blocked, not failed:** a real Clerk sign-in with a second factor. Needs a person.

**Decided here:** retry needs enough units for the steps waiting on it too; a run keeps steps and units in one row; Marketer is
still the brief's Creator. **Rollback and gaps:** `director.md`, sections 8 and 9.

## Phase 08: client engagement workspace

**Done**, on invented records. See `engagements.md`. Started from `bfef1e3` on `rebuild/engineering-os`, clean, right after
Phase 07. Client checks, lead rules, `projectId` on reviews and proposals, asset versions, storage and exports were read first.

- Engagements with their own id, links to existing records, milestones with judged criteria, a timeline, files, and a preview
  of what a client could be shown. Director can be asked from inside one
- New: `convex/engagements.ts`, `convex/engagementFiles.ts`, `convex/lib/engineeringOs/engagements/`,
  `src/components/engineering-os/engagements/`, `/admin/os/engagements`. `convex/_generated/api.d.ts` was written by Convex
- Five tables added, and optional fields on events and plans. No existing record is changed, linked or turned into one of these
- `convex/lib/builders.ts`: an action may say it is allowed in a synthetic workspace. Only the two file actions do
- The examples are version 5: **reset and seed them again**

| Command | Result |
|---|---|
| `npm test`, in two halves | 177 files, 1,609 tests pass |
| `npm run typecheck`, `npm run lint` | Pass. 0 errors, 11 warnings, as before |
| `npm run build`, `npm run assert:no-secrets` | Pass. 277 files scanned. With production settings every Engineering OS page answers 404 |

**Checked in a browser** against a backend on this machine, with an invented sign-in: client to engagement, evidence opened and
closed, a lead refused without a reason and then linked, a file added and downloaded, a brief made and filed, a criterion judged,
the timeline filtered and reloaded, the preview and its file, the second engagement empty of the first, another person refused,
and access taken away while a page was open. 390, 768 and 1440 px. No console errors.

**Found and fixed on the way:** Director's history named the client, and is read by people who may not see that client. A panel
asked the server without end, because a query's name is a new object each time it is written.

**Blocked, not failed:** a real Clerk sign-in with a second factor. Needs a person. **Rollback and gaps:** `engagements.md`.

## Between Phases 08 and 09: getting in (2026-12-24)

The owner could not see any of it. Three causes, each found and fixed:

1. The team's address asked for two-factor, which the live sign-in does not offer. It now takes the app's sign-in (`address.md`)
2. The live backend most likely had no staff record for the owner. A scheduled job adds it once (`staffAdmin.ensureOwner`)
3. Engineering OS was refused in production. By the owner's decision it is on there for Platform Admins, with invented data
   only (`isolation.md`). **This replaces the Phase 03 rule for that one deployment**

New tests cover the live deployment: a customer, support staff and a signed-out person are refused, a real organization is never
opened even with a grant, the off switch works, and the example is planted once and replaced safely.
