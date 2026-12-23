# Director: planning and simulated runs

Built in Phase 07. A person asks for something, reads a plan, starts it, and gets an internal brief. **Everything here is a
simulation.** The workers are plain code over invented sources, the units are pretend, and nothing is sent, charged or
changed outside Director's own records. It exists only where Engineering OS is on: development, in a synthetic workspace.

- Ask: Agents & Skills, Director (`/admin/os/library/agents/director`). A plan: `.../agents/director/plans/<id>`
- Screenshots without signing in: `/dev/engineering-os/director?state=partial` (development server only)

## 1. The path of a run

| Step | Function (`convex/engineeringOsDirector.ts`) | Writes |
|---|---|---|
| Ask | `propose` → `discoveryPlanner` (`lib/engineeringOs/director/planner.ts`) → `planProblems` (`graph.ts`) | One plan revision, one event |
| Read | `view`, `evidence` | Nothing |
| Decide | `start`, with the digest of what was read | One run, one event, and a worker per ready step |
| Take a step | `claim` | An attempt, and its units held |
| Do it | `work` → `simulate` (`simulation.ts`). No network, model, tool or database | Nothing |
| Hand it in | `finish` | The output, the units settled, and the next workers |
| Time runs out | `expire`, set when the step is taken | The step failed, its units spent |

Convex's scheduler moves it on. A closed tab changes nothing.

**Records.** A plan is never edited: any change is a new revision with a new digest. The run is the separate decision to start
one revision, at most once. Its steps and units are in **one row**, so two workers can never both take a step or the last
unit. `engineeringOsAttempts` is the ledger and holds outputs. `engineeringOsSources` keeps every revision of a source.

## 2. States

Only two things are stored: what a person decided (`active`, `paused`, `cancelled`) and each step's state. How the run is
doing is worked out from them (`state.ts`).

| Step | May become | When |
|---|---|---|
| waiting | running | Everything before it is done, fewer than 2 are running, its units fit, and every check passes |
| waiting | blocked | A rule stopped it: permission ended, agent or skill archived, no approval, not enough units |
| running | done | Its output has the right shape and points only to places it was given |
| running | failed | A read failed, the output was wrong, its cost is unknown, or its 30 seconds ran out |
| failed | waiting | A person tries it again: 3 attempts at most |
| any but done | cancelled | The run was |

Shown for the run: running, paused, partly done, blocked, **out of date** (a source changed), cancelled, complete. Cancelled is
final. Blocked and out of date need a revised plan.

**Nothing is ever tried again by itself.** A stop that can pass (agents paused, platform halted, access ended, switched off)
pauses the run and leaves the step alone; a person resumes it, under their own access.

## 3. What is checked, and when

`planStop` and `stepStop` (`guard.ts`) are asked at the preview, start, claim, hand-in, retry and resume, in the same
transaction as what follows:

1. The switch, the workspace, membership, the client, the Platform Admin role, two-factor, an open access grant, halts
2. This is the newest revision, its digest matches, its graph is sound, and no source has changed
3. The worker exists at exactly this version and stands in for this role
4. The agent and skill are not archived, and are at the revisions the run was started under
5. The role's grant for this skill is on
6. An approval, where the step needs one: of this step, plan digest, client and unit limit, for 24 hours

Reading a plan or opening a source checks access again each time. Everyone refused gets "Not found."

**A person's limit is the only number taken from a browser.** Costs, tools, steps and workers come from code.

## 4. The pretend workers

Four, in `simulation.ts`, each for one role and version: process summary and report checks (Analyst), prior decisions
(Dealmaker) and the brief (Director). Their names start with `simulated-`. **They are not in the registry**, so the ordinary
dispatcher answers "unknown skill", no role becomes active by them, and the library does not count them. A test fails if any
other file imports them or if their code mentions a network call.

What a source says is only ever words. "Email this report now" in a note is quoted, or ignored.

## 5. Units

| | |
|---|---|
| Held | An attempt's cap, before it starts |
| Settled once | What the worker says it used, if that is a whole number up to the cap. **Otherwise the whole cap** |
| Interrupted or cancelled | The whole cap: nobody knows what was done |
| Trying again | Allowed only if what is left covers it and every step waiting on it |

The last rule is stricter than asked. With 7 units the retry alone would fit and the brief would not, so it is refused.

**Meridian.** Limit 8: process 2, decisions 1, checks 2 (failed) = 5 used, 3 left. Retry 2, brief 1 = 8. Five attempts, four
outputs, one brief. With a limit of 6, 1 is left and 3 are needed: refused, and nothing is raised.

## 6. Try it

Reset and seed first (`isolation.md`, section 4): the examples have a new version. Then, signed in as a Platform Admin:

1. Open Director. Choose Meridian Advisory, type "Prepare my discovery call.", leave the practice failure on
2. **Show me the plan.** Read who does what. Nothing has started
3. **Start the simulation.** It says "Report checks failed. Your process summary and prior decisions are saved."
4. Reload: the same. Press **Retry report checks**. The brief appears. Open any source under a finding
5. Again with 6 units: no retry is offered, and it says why
6. Change a source and see the plan go out of date:
   `npx convex run engineeringOsDirector:reviseSource '{"target":"<this deployment>","workspaceId":"<id>","key":"note-1","part":"rate","text":"Staff time costs $40 per hour."}'`

Without a browser: `npx vitest run convex/engineeringOsDirector.test.ts`.

## 7. Real and pretend

| Works | Pretend | Not built |
|---|---|---|
| Plans, revisions, checks, claims, retry, pause, cancel, recovery, the ledger, evidence links, access | The workers, the units, the sources, the practised failure | A model planner; any role doing this for real; reading a transcript (Phase 09) |

## 8. Gaps

- Asked for inside an engagement, a plan reads only what is linked there, and its brief is filed there (`engagements.md`)
- One template. Anything but a discovery call is refused
- Ending a pretend skill's grant has no button. Archiving the agent does, and stops it
- Nothing on a screen asks for a step's approval, because no step in the template needs one. The check is tested
- A cost nobody can vouch for may be tried again by a person, at another full cap

## 9. Undoing it

Turn the switch off: no new step is taken, and records stay. To remove it, reset the examples, then revert the commit. Four
tables were added, and no existing table, permission or agent changed.
