# Engineering OS: agent lifecycle and skill transfer

Phase 05. Where an agent or a skill version stands in one organization, how it is archived and brought back, and how a
skill is shared or handed over. The screen is **Engineering OS, then Agents & Skills**.

**The controls work only in a synthetic workspace, in development. The guard they rely on works everywhere.** No real
agent was archived, activated or reassigned.

## 1. States

| State | May work | Can become |
|---|---|---|
| Available | No | Experimental, Active, Archived, Deprecated |
| Experimental | Simulation, in a synthetic workspace only | Available, Archived, Deprecated |
| Active | If every other check passes, each time | Available, Archived, Deprecated |
| Archived | No. History only | Available (a restore) |
| Deprecated | No. Says what to use instead | Archived, Available (a restore) |

**Before anyone changes anything there is no row**, and the state shown is read from what the product already keeps:

| What exists | Shown as |
|---|---|
| Agent switched on or suggesting | Active |
| Agent off, or planned | Available |
| Agent retired | Deprecated |
| Agent allowed an example skill in this workspace | Experimental |
| Skill that runs in the product / example / reserved | Active / Experimental / Available |

To the product's own guard **no row means nothing changed**: it runs as it always has.

**To make something active** it must be reviewed since its last restore, be built, be allowed at least one skill, and have
every such skill in use with its contract checks passing. So Advisor, Marketer and the other planned roles cannot be,
and nor can Dealmaker here, which is allowed nothing in this workspace.

**A restore** gives Available, marked "to be reviewed". The review clears the mark and allows nothing. Making it active is
a third, separate request. Schedules stay paused. Archiving a second time does not skip the review.

## 2. The guard

`convex/lib/agentLifecycle.ts`. Each row has a `revision` that only goes up. Work carries the revision it was asked for
under, and is refused if the agent or skill is not active, or if the revision has moved. So an archive, a restore and an
activation still leave old work stopped. Work with no revision counts as 0. Kinds that carry only a time are old if asked
for at or before the last change.

It does not depend on the Engineering OS switch. A row can stop work and can never allow any.

### Every path that can do an agent's work

| Path | Where it is stopped | Test |
|---|---|---|
| Any run: screens, chat, first package, weekly plan, trends, objection playbook, automatic briefs | `startRunFor`, `convex/runs.ts` | `agentLifecycle` |
| Each step of a run; answering its question; resuming it | `prepare` | `agentLifecycle` |
| A tool's effect | `commitTool`, in the same transaction | `agentLifecycle` |
| A model or page read already out | Kept as history. The next step is refused | `agentLifecycle` |
| Old slugs (`sales`) | The guard follows them | `agentLifecycle` |
| The old on switch | `workspace.setAgentState` | `agentLifecycle` |
| Questions about a report, and research from them | `followups.ask`, `run`, and before the model | `chat` |
| The session's opening conversation | `intake.load`: no model is called; starting is refused | By reading; the start is tested |
| Images, and each further paid attempt | `creativeImages.generate`, `forMake` | `creativeImages` |
| CRM changes and messages an agent proposed, even approved | `proposeAgentAction`, `claim` | `comms` |
| Voice notes | `makeAudio`, `audioJob` | `voiceNotes` |
| Brief emailed, or linked in a calendar | `briefToAnnounce`, `linkTarget` | `briefCalendar` |
| "Report ready" email | `reportToAnnounce` | `emailReminders` |
| Dealmaker's briefs, end-of-day post, scorecard, proposal nudges | `dealmakerOn`, `postScorecard`, `nudges` | `autoBriefs`, `endOfDay`, `dealmakerProof`, `proposalPage` |
| Synthetic work: queue, claim, result, filing, retry, delegation, schedule | `convex/engineeringOsWork.ts` | `engineeringOsLibrary` |
| Agent to agent in the product | **Does not exist** | |
| Browser practice tasks | Started by a person, tied to no agent, perform nothing | Not guarded |
| Reading files, sites and calls; syncs; "first package" email | Tied to no agent | Not guarded |

## 3. Changing a state

1. **Preview**: what stops, what carries on, who else relies on it, what is in the way.
2. **Decide**: a reason, a tick, one button. If the state, its schedules, who uses it or what blocks it changed since,
   the server refuses and the person looks again.
3. **One transaction**: the new state, revision + 1, schedules paused, one event.
4. **Afterwards**, queued jobs are marked blocked, 25 at a time, and the history gets the real number.

**The jobs are deliberately not part of step 3.** The first version read the queue there. On a real backend a busy queue
then made the archive wait: in eight bursts, all 96 jobs finished first. Now, of 96, 10 were refused, 81 were
blocked and 5 finished into history. None was filed. If step 4 is interrupted the jobs still cannot run.

| When the archive lands | What happens |
|---|---|
| Before a job starts | Blocked |
| While it is worked out | The result is kept as history. Nothing follows |
| Before it is filed | Not filed |
| After it was handed over | "Nobody knows if it arrived". Never "cancelled", never sent again. A late answer is recorded and starts nothing |

**One operation id, one result.** The same request again gives the same receipt. The same id with other contents is refused.

**Archiving an agent** leaves its skills, and other agents' use of them, alone. **Archiving a skill version** stops it for
everyone, so it is refused while another agent still uses it. No other version is ever put in its place.

## 4. Sharing and transferring

| | Share version | Transfer ownership |
|---|---|---|
| Owner | Stays | Changes, in this workspace |
| Other agent | May use this exact version | May use it |
| First agent | Unchanged | May still use it, until someone ends that |

Never moved: tools, credentials, memory, conversations, schedules, past approvals, finished or queued work.

1. **Set up.** Refused, with the reason, if the other agent has nothing built to try it with, the skill needs tools it is
   not allowed, nobody has said how to judge the result, either is archived, or another transfer of it is open.
2. **Compare.** Both do the same invented brief. The candidate gets no permission, pass or fail.
3. **Judge.** Refused for the wrong shape, a broken rule, or any difference except in fields marked as free wording.
4. **Decide.** A separate approval. The agents, skill, owner, brief and age (one day) are checked again. If any part of
   the save fails, all of it is undone and the failure is kept.
5. **Give back.** Only while it is still the latest change of owner. Nobody's permission changes.

**Ownership in this workspace** is a row in `engineeringOsOwners`. The skill's owner in the shared catalog
(`skills.agentSlug`) and in its module are not touched, and no other organization sees it. A row for a shared use counts
only while its finished transfer vouches for it, and only for a skill that needs no tools.

**Permissions** have separate names (`archive`, `restore`, `activate`, `share`, `transfer`, `review`, `dispatch`, `read`).
Today one staff role holds them all and the other only reads. They can be split without changing the functions.

## 5. The example

Alder Finch Accounting (fictional): $2,000, 8 qualified conversations, LinkedIn against paid ads. $250 for each one held is
a **target**. There is no forecast, and no field to put one in.

| | |
|---|---|
| Skill | `example-channel-plan`, version 1: plain code, no model. **Not** the product's channel plan, which is still not built (G7) |
| Careful planner (test double) | Same plan, other words. **Matches** |
| Click counter (test double) | Counts 8 clicks as 8 conversations. The right shape, and **refused** |

Marketer (the brief's "Creator") has nothing built, so it stays planned and the test doubles stand in. They are not
roles and are not counted.

### Walk through it

Set up and sign in as in `isolation.md`, section 5. **Seeded before this phase? Reset both examples and seed again**:
they are now version 3.

1. **Agents & Skills**: 14 agents, two test doubles, four others named below.
2. Skills, **Example channel plan**, *Transfer ownership* to Click counter. Compare. It is refused.
3. The same skill, *Share version* with Careful planner. Compare, read both, approve.
4. Agents, **Strategist**, *Run the example*, then *Archive*. Read the preview and confirm.
5. *Archived* now lists Strategist. Its results still open, and still say Strategist.
6. **Careful planner**, *Run the example*: it still works.
7. Strategist, *Restore*, *Review*, *Make active*. The schedule stays paused.

Without signing in, `/dev/engineering-os/library` draws every state with invented data. It proves layout, not permission.

## 6. Undoing it

- **A decision:** restore, give back, or end a use. Each adds to the history and removes nothing.
- **The example:** the reset lists everything the library added, counts it in the confirmation, and removes it.
- **The code, before a deployment:** reset both examples, then revert the commit.
- **After one:** revert the code but keep the schema additions: `agentRuns.lifecycle`, `creativeImages.askedAt` and the new
  tables. **If any agent has been archived, keep the guard too.** Without it, work it is holding back could run.

## 7. Gaps

- **No screen or function can archive an agent in a real organization.** The guard is ready; the controls are not opened.
- Nothing turns a paused schedule back on, and no clock runs one. `engineeringOsWork:runDue` is run by hand.
- A synthetic queue only. In the product, a run waiting for an answer keeps saying so until someone answers; then it stops.
- Real skills cannot be shared: they need tools, and no comparison exists for a model's work.
- Two versions of one skill cannot exist at once until a module keeps its old one.
- If the first package's agent is archived halfway, the package stays "running", as it does today when it is switched off.
- Clerk sign-in on the shared development deployment has still not been tried by a person.
