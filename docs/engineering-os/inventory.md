# Engineering OS: capability inventory

Phase 01 audit. Everything here was read from code at `80881af38cd842af25584592bdbaa5cbac0b3fe6` (`main`,
pull request #365). Generated files were used only as a cross-check. Line numbers are for that commit.
"Gap" numbers (G1 to G12) are listed in section 8 and used in `plan.md`.

## 1. The words used here

| Word | Means |
|---|---|
| Implemented | A module or function with real behaviour exists |
| Wired | A screen, cron or other function calls it |
| Tested | A test in the repository exercises it with a scripted model (no real model or provider) |
| Live record | The repository records a run with a real model. It is a record, not something this audit saw |

"Live" in `convex/catalog.ts` is a product switch. It does not say a skill has been proven with a real model.
**Production was not inspected.** This environment holds a deploy key, and the charter forbids using it, so
nothing here says what production is running or which keys it has.

## 2. Agents

Source of truth: `convex/catalog.ts`, copied to the `agents` and `skills` tables by `convex/lib/agents.ts`
(`ensureAgents`), from `workspace.syncCatalog`, `workspace.create`, `seed.agents` and the agent migration.

| No. | Stable slug | Display name | Department | Catalog status | Skills in the catalog |
|---|---|---|---|---|---|
| 1 | `growth-architect` | Strategist | growth | live | market-intelligence, offer-intelligence, campaign-strategy (coming soon), creative-production, funnel-architect (coming soon), growth-diagnostics, landing-page-teardown |
| 2 | `campaign-execution` | Marketer | growth | planned | none |
| 3 | `sales-conversion` | Dealmaker | sales | live | pipeline-forensics, conversation-intelligence, deal-briefing, follow-up-engine, objection-playbook, proposal-architect |
| 4 | `activation` | Starter | customer-success | planned | none |
| 5 | `retention` | Keeper | customer-success | planned | none |
| 6 | `expansion` | Expander | customer-success | planned | none |
| 7 | `operations-intelligence` | Operator | operations | planned | none |

- The old slug `sales` still maps to `growth-architect` (`RENAMED_AGENTS`). It must keep doing so.
- The foundation brief's six agents (Compass, Scribe, Assay, Relay, Sentry, Helm) are not in code.
  `docs/rebuild/v2-brief-agents-and-areas.md` replaced them, and the seven-agent catalog replaced that.
- Each organization has one `workspaceAgents` row per agent: off, suggesting or on. New organizations start
  with every agent off. Owners and Admins change it (`workspace.setAgentState`).
- Disposition: keep all seven rows and slugs. New roles are added beside them (see `plan.md`).

## 3. Skills

The registry is `convex/lib/skills.ts:23`. It holds the fifteen modules named in the prompt and three
development ones. **No product module was added or removed at HEAD.** `convex/skills/dealmaker/doctrine.ts` is
a shared prompt helper, not a skill.

### 3.1 What every run shares

- **One door**: `startRunFor` (`convex/runs.ts:311`). It checks credit, role (Member or above), the project's
  organization and client, that the skill exists, that the agent is live, on and owns the skill, pause and
  halt, the day's cap and the spending limit. It then writes `agentRuns` and an audit row and schedules
  `runs.step` and `runs.expire`.
- **Public start**: `runs.start` (`convex/runs.ts:435`). It takes any registered slug (G9).
- **Tools are declared**: a skill can call only its own `tools` (`assertDeclared`). Collected text is wrapped as
  untrusted (`wrapUntrusted`, `convex/lib/registry.ts:104`).
- **Approval**: a finished run's draft joins the queue (`runChanged`, `convex/lib/briefing.ts:136`), except
  deal-briefing and conversation-intelligence, which are internal work (`INTERNAL_WORK`, line 122).
- **Stored on every run**: slug, never a skill version (G8).
- **Caps** come from `convex/lib/caps.ts`. Below they are cents per run / per day. Without its own row a skill
  uses the agent default, 25 / 200.

Permission is "Member or above" to start and "Owner or Admin" to approve unless a row says otherwise. Every
skill listed is **implemented, wired and tested**. The last column says what the repository records beyond that.

### 3.2 Strategist's skills (`growth-architect`)

| Module → slug | Started from | Reads | Writes and side effects | Caps | Tests | Live record |
|---|---|---|---|---|---|---|
| `marketIntelligence` → `market-intelligence` (needs a project) | `runs.start` from the research chat and assignment form; `onboarding.ts:424` (free); `firstPackage.ts:164` | Project scope, profile, facts, web, YouTube, ad library, saved Meta results | `marketReport` asset, versions, evidence, `sourceRefs`, `sourceStatus`; report-ready email. Can stop and ask a question | 300 / 2500 | `marketIntelligence.test.ts` (13), `acceptance.test.ts` | Two runs on dev, 2026-11-04 (`phase-2-progress.md`) |
| `offerIntelligence` → `offer-intelligence` | `offerRuns.ts:46` (Offers tab), `skillIntake.ts:378` (chat), `firstPackage.ts:170` | **An approved market report**, profile, facts, offer cards, decisions, Meta results, results files | `offerAnalysis` asset with evidence; report-ready email. `offerRuns` also writes the `offerDetails` fact (G10) | 150 / 1000 | `offerIntelligence.test.ts` (19), `offers.test.ts` | None found |
| `growthDiagnostics` → `growth-diagnostics` (needs a project) | `skillIntake.ts:378`, Start diagnosis button (`runs.start`) | The business's own data: Meta, results files, decisions, profile | `growthDiagnosis` asset with a 90-day roadmap; report-ready email | 100 / 1000 | `growthDiagnostics.test.ts` (18) | None found |
| `creativeProduction` → `creative-production` | `creative.ts:167` (Creative tab) | Brand kit version, offer card, references | `adCopySet` asset; patches `creativeRequests`. Publishes nothing | 150 / 1500 | `creativeProduction.test.ts` (14) | None found |
| `landingTeardown` → `landing-page-teardown` (needs a project) | `landingTeardown.ts:187` (Pages tab), `firstPackage.ts:213` | Up to six public pages through the page reader, profile, decisions | `pageTeardown` asset; report-ready email | 300 / 1500 | `landingTeardown.test.ts` (21) | None found |
| `landingPageBuild` → `landing-page-build` (**hidden**) | `firstPackage.ts:176` only, when a business has no website | Offer analysis, cards, profile, facts, Meta results | `landingPage` asset and version | 200 / 1000 | `landingPageBuild.test.ts` (5) | None found |
| `industryTrends` → `industry-trends` (**hidden**) | `planner.monthly` cron | Profile, clients, web search | Briefing posts only, and only while the switch is on | 120 / 120 | `trends.test.ts` (7) | None: "Not yet verified with a real web read" (`tasks-briefing-home.md`) |
| `taskProposer` → `task-proposer` (**hidden**) | `planner.weekly` cron and `planner.changed` | Approved work, decisions, tasks, clients | `agentTasks` proposals with approvals; weekly growth report in the Briefing | 30 / 120 | `tasks.test.ts` (24) | None found |

Outputs of `campaign-strategy` (`catalog.ts:102`) and `funnel-architect` (`catalog.ts:104`): **not implemented**.
They are catalog cards marked coming soon, with no module.

### 3.3 Dealmaker's skills (`sales-conversion`)

| Module → slug | Started from | Reads | Writes and side effects | Caps | Tests | Live record |
|---|---|---|---|---|---|---|
| `pipelineForensics` → `pipeline-forensics` (needs a project) | `dealmakerChat.ts:255` | Synced CRM deals, stages, activity | `pipelineReview` asset, evidence. Changes nothing in the CRM | 100 / 600 | `pipelineForensics.test.ts` (8) | None found |
| `callReview` → `conversation-intelligence` (needs a project) | `callReviews.ts:104` (Calls tab, Dealmaker chat) | One transcript shared with Dealmaker, or the closer's notes; Playbook; CRM deal | `callReview` asset; `dealFacts`; `dealCommitments`; a recap **draft** in Comms; **proposed** CRM changes. Files nothing if its checks fail. Coaching notes: Owner only | 60 / 600 | `callReview.test.ts` (11) | None found |
| `dealBriefing` → `deal-briefing` (needs a project) | `dealBriefings.ts:155` (Calls tab, chat, `autoBriefs.sweep`) | CRM lead, linked calls, setter's hand-off, Playbook, the lead's public website | `preCallBrief` asset; brief-ready email; adds a link to a calendar event where an Owner allowed it | 25 / 300 | `dealBriefing.test.ts` (14) | None found |
| `followUpEngine` → `follow-up-engine` | `dealFollowUps.ts:59` (Comms tab, chat) | CRM board and contacts. Refuses without a CRM | **Drafts** in Comms. Sends nothing | 100 / 600 | `followUpEngine.test.ts` (3) | None found |
| `objectionPlaybook` → `objection-playbook` (needs a project) | `objectionPlaybook.ts:106` (Playbook tab, weekly cron) | Objections heard on calls, Offer folder, approved lessons | `objectionPlaybook` asset; tracks on `objectionRuns`, shown once approved | 150 / 600 | `objectionPlaybook.test.ts` (6), `objectionTracks.test.ts` (7) | None found |
| `proposalArchitect` → `proposal-architect` (needs a project) | `proposals.ts:125` (Calls tab) | One passing call review, Offer folder, lessons | `proposal` asset, `proposals.view`. Waits for approval | 100 / 600 | `proposalArchitect.test.ts` (6), `proposalPage.test.ts` (4) | None found |
| `playbookStudy` → `playbook-study` (**hidden**) | `playbook.ts:413` (Playbook tab, Drive files) | Shared transcripts, pasted text, Drive text, own website, YouTube through Gemini | `playbookItems`; updates `playbookStudies`. No asset, no approval | 25 / 200 | `playbookStudy.test.ts` (6) | None found |

`docs/rebuild/dealmaker.md` section 11 says what a real model writes in each Dealmaker skill, and what it
costs, is not proven.

### 3.4 Development skills

`test-echo`, `test-research` and `test-sources` run only where `ALLOW_DEV_SKILLS` is `"true"`
(`convex/lib/registry.ts:96`).

### 3.5 Disposition

| Skills | Recommendation |
|---|---|
| All fifteen product modules | **Keep** in place: slug, owner, tools, output kind, prompts and caps unchanged |
| The four hidden modules | **Keep and register as internal**, so an inventory or archive screen can show them without putting them on the rail |
| `campaign-strategy`, `funnel-architect` | **Keep the ids**; build campaign-strategy in the Strategist phase (19). Leave funnel-architect as coming soon |
| Three development skills | **Keep**, development only |

Nothing here is recommended for removal.

## 4. Background entry points

### 4.1 Crons (`convex/crons.ts`, 21)

All are internal functions with no caller identity. "Paid" means it can start model work that spends credits.

| Function | Every | Effect | Default |
|---|---|---|---|
| `agentsMigration.backfillIfNeeded` | 10 min | Finishes the agent rename | No-op once done |
| `organizationsMigration.backfillIfNeeded` | 10 min | Accounts and role words | No-op once done |
| `clientsMigration.backfillIfNeeded` | 10 min | Links client brand kits | No-op once done |
| `approvals.backfillIfNeeded` | 10 min | Queues older drafts | Once |
| `platform.ensureDefaultRoutes` | 1 h | Fills missing model routes | On |
| `metaAds.syncAll` | 3 h | Reads Meta ads | Where connected |
| `highLevel.syncAll` | 6 h | Reads the CRM; removes connections signed out for 30 days | Where connected |
| `bookings.syncAll`, `googleData.syncAll` | 6 h | Reads calendars and Google data | Where connected |
| `billingActions.retryUnsynced` | 1 h | **Resends credit charges to Autumn** | Off while billing is off |
| `emailReminders.sendCheckInsDue` | 1 h | **Sends email** to Owners and Admins | Needs a Resend key |
| `exports.removeExpired` | 6 h | **Deletes** export files after a week | On |
| `briefing.sweep` | 1 h | Briefing alerts | On |
| `planner.weekly` | 6 h | **Paid**: `task-proposer`, once a week, as the Owner | **On** unless switched off |
| `planner.monthly` | 6 h | **Paid**: `industry-trends`, once a month | Off |
| `firstPackage.startWaiting` | 1 h | **Paid by Vistrial**: queued first packages | On |
| `dealmakerProof.weekly` | 6 h | Scorecard post, no model | Where Dealmaker is on |
| `objectionPlaybook.weekly` | 6 h | **Paid**: talk tracks | Off, Owner only |
| `proposalPage.nudges` | 6 h | Drafts one follow-up per unopened proposal | On; drafts only |
| `autoBriefs.sweep` | 15 min | **Paid**: pre-call briefs, within a monthly cap | Off, Owner or Admin |
| `endOfDay.sweep` | 1 h | End-of-day reports, no model | Where Dealmaker is on |

Tests: seventeen of the functions are called directly in a test. Four are not: `metaAds.syncAll`,
`googleData.syncAll`, `billingActions.retryUnsynced` and `approvals.backfillIfNeeded`. No test runs the cron
table itself. Disposition: **keep all**. Phase 03 must decide which run in a rehearsal deployment: five can
start paid model work (two of them on by default), one sends email and one resends charges.

### 4.2 HTTP

| Route | Handler | Check | Effect |
|---|---|---|---|
| `GET /meta/callback` | `convex/http.ts:24` | OAuth state | Stores a Meta connection |
| `GET` HighLevel callback | `convex/http.ts:85` | OAuth state | Stores a CRM connection |
| `POST` HighLevel webhook | `convex/http.ts:104` | Ed25519 signature | UNINSTALL removes the connection's data |
| `GET` one callback per OAuth app | `convex/integrationHttp.ts:49` | OAuth state | Stores a connection, then a first read |
| `POST /integrations/webhook/<provider>/<hook>` | `convex/integrationHttp.ts:72` | Hook id, size limit, signature, repeat check | Records a delivery |

The public proposal page `/p/[token]` calls three `serverMutation`s (`page`, `seen`, `accept`) through
`src/lib/proposals/server.ts`, which holds `PUBLIC_FORM_SECRET`. Anyone with the link can accept.

### 4.3 Scheduled by an event

| Group | Functions | Scheduled from | Leaves Vistrial? |
|---|---|---|---|
| Runs | `runs.step`, `runs.expire`, `runs.askTimeout` | `runs.ts:429, 430, 1223, 1286, 1450` | To the model provider |
| Notices | `emailReminders.sendReportReady`, `sendFirstPackage`, `briefEmail.sendBriefReady` | four save tools, `firstPackage.ts:282`, `dealBriefing/tools.ts:320` | **Yes, email** to the team |
| Calendar | `briefCalendar.addLink` | `dealBriefing/tools.ts:322` | **Yes**, where allowed |
| CRM | `crmActions.execute` | `crmActions.ts:319, 341`, after approval | **Yes**, a CRM write or message |
| Planning | `planner.changed` | `assets.ts:254`, `decisions.ts:443`, `briefing.ts:212` | No. Paid run |
| Conversations | `intake.step`, `followups.answer`, `followups.research` | `intake.ts`, `followups.ts` | To the model provider |
| First package | `firstPackage.advance` | `firstPackage.ts:224, 298` | No. Paid by Vistrial |
| Pages | `siteCaptureActions.run`, `pageReadActions.next`, `browserAccess.capture`, `expireApproval` | their own modules, `clients.ts` | Reads public or connected pages |
| Media and files | `creativeImageActions.make`, `referenceActions.analyse`, `callNotes.transcribe`, `voiceNotes.*`, `files.read`, `resultUploads.parse`, `imports.parseFile`, `exportActions.build` | their own modules | Some call a provider |
| Integrations | `highLevel.syncOne`, `pruneStale`, `removeData`, `dropPending`, `bookings.syncOne`, `googleData.syncOne`, `integrations.sweepReads` | their own modules | Reads; removes stored data on disconnect |
| Billing | `billingActions.push`, `settleExtraOrganizations` | `lib/billing.ts:157`, `organizations.ts` | **Yes**, Autumn |
| Forms and upkeep | `publicSubmissions.notify`, `usage.backfill`, `secretsMigration.encryptExisting`, `perf.batch`, migrations | their own modules | Notify sends email |

Run by hand only: `agentLaunch.announceLive`, which emails a planned agent's waitlist.
Disposition: **keep all**.

## 5. Organization and client boundaries

**Organization.** `workspaces` is the organization. Every public function goes through a builder in
`convex/lib/builders.ts`: `workspaceQuery` (46), `workspaceMutation` (96), `adminMutation` (111),
`ownerMutation` (125), `staffQuery` (232), `serverMutation` (277). A record of another organization answers
"Not found."

**Roles.** Owner, Admin, Member, Viewer. Members and Viewers see only clients they are assigned to
(`clientAssignments`), and the organization's own work unless that is switched off for them.

**Optional client ids.** 46 tables in `convex/schema.ts` have a `clientId`. It is optional on all of them except
`clientAssignments`. **A missing `clientId` means the organization's own work.** So a function that forgets to
copy the client does not fail: it files the client's work as the organization's (G10).

**The guard.** `convex/lib/clientGuard.ts` hides rows of clients a Member may not see. It covers a fixed list
of tables. These have a `clientId` and are **not** on it (G5):

| Table | Protection today |
|---|---|
| `callReviews`, `callNotes`, `proposals`, `dealBriefings`, `objectionRuns` | Each function calls `ctx.clients.require`. Tested in this phase; no leak found |
| `usageItems` | The usage page filters by client itself (`convex/usage.ts`). Read, not tested here |
| `billingLedger`, `crmOauthStates` | Read by billing and connection code only. Read, not tested here |

`docs/rebuild/organizations-and-clients.md` 4.4 says the guard is one level below each function "so none can
forget". That is not true for these tables.

**No client id at all** (organization level by design): `metaAdSnapshots`, `driveFiles`, `creativeReferences`,
`browserTasks`, `firstPackages`, `growthGoals`, `businessFacts`, `profileVersions`.

**No engagement record.** `proposals.projectId`, and the same field on call reviews, briefs and objection runs,
points at `researchProjects`. That is a run's scope, not client delivery work.

## 6. Trace: a channel strategy request

The request used: "Build me a channel strategy".

| Step | What happens | Where |
|---|---|---|
| 1 | The person types it in the Strategist chat | `src/components/chat/agent-chat.tsx` → `agentChat.send` (`convex/agentChat.ts:201`) |
| 2 | Pattern matching in code looks for market, offer or growth words. "Channel" is none of them | `convex/lib/chatRouting.ts:64` |
| 3 | The chat asks "I can take this three ways. Which do you want?" Nothing runs | `convex/agentChat.ts:173` |
| 4 | The person picks "Work on my offer", answers, and sees a plan with its budget | `convex/skillIntake.ts` |
| 5 | They press Start | `convex/skillIntake.ts:323` → `startRunFor` |
| 6 | Offer Intelligence reads an **approved market report**. Without one the run fails with `no_approved_research` | `convex/skills/offerIntelligence/tools.ts` |
| 7 | It saves an `offerAnalysis` draft. Each proposed change names one channel and is measured the way that channel is | `convex/skills/offerIntelligence/channels.ts` |
| 8 | The draft waits in approvals; an Owner or Admin approves | `convex/approvals.ts:93` |

**Proven** by `convex/engineeringOs.baseline.test.ts`: strategy output is reachable from chat to approval.

**Not a channel strategy.** What prevents one (G7):

- `campaign-strategy` has no module; opening or starting it is refused.
- "Create a 90-day marketing channel plan" goes **straight to Growth Diagnostics without asking**, because
  "90-day" scores for that skill.
- LinkedIn is not a known channel. Email exists only inside "cold outreach" and "warm".
- No recommended primary channel, budget split, seven-day test or stop condition is produced.

## 7. Trace: call review → proposal → approval

| Step | What happens | Where |
|---|---|---|
| 1 | A Member or above asks for a review of a transcript shared with Dealmaker, confirming its credit budget | `callReviews.request` (`convex/callReviews.ts:46`) |
| 2 | The run reviews the call. Quotes must match the transcript. It files facts, commitments, a recap draft and proposed CRM changes. It joins no approvals queue | `convex/skills/callReview/tools.ts` |
| 3 | A person asks for a proposal. The review must have passed its checks, and the Offer folder needs a package and a price | `proposals.request` (`convex/proposals.ts:81`) |
| 4 | The run writes it. **The price is copied from the Offer folder in code**, never written by the model. A `proposal` asset is saved and `proposals.view` is filled | `convex/skills/proposalArchitect/` |
| 5 | The draft joins the approvals queue | `askAssetReview` (`convex/lib/briefing.ts:111`) |
| 6 | An Owner or Admin decides, in the queue or on the asset page | `approvals.decide` (`convex/approvals.ts:93`), `assets.approve` (`convex/assets.ts:257`) |
| 7 | A Member or above shares it: a secret link and an email **draft** | `proposalPage.share` (`convex/proposalPage.ts:79`) |
| 8 | The lead opens it and types a name to accept, once. Marking the deal won is proposed to the Owner | `proposalPage.accept` (`convex/proposalPage.ts:166`) |

**Proven** end to end by the same test file, running both real skills with a scripted model.

What does not hold (all shown by tests): G1, G2, G4. Payment says "not set up yet" unless a Stripe key exists,
and nothing creates a payment link.

## 8. Gaps

**Since fixed** (see "Fixes after Phase 03" in `progress.md`): G1, G2, G5, G6, G9, G10, G11, and the misrouting in
G7. G8 was closed by Phase 04 (`registry.md`). **Still open:** G3 (a link cannot be revoked), G4 (Members can decline), G7 (no channel strategy skill),
G12 (by design; Phase 04 adds nothing to those tables). The table below is the audit as it was written.

"Proven" means a test shows today's behaviour. "Read" means it was seen in code only. Nothing was fixed:
Phase 01 changes no behaviour.

| | Gap | Evidence | Matters for |
|---|---|---|---|
| **G10** | **Client data crosses into the organization.** `offerRuns.analyse` (`convex/offerRuns.ts:46`) does not pass the card's client to the run, and saves the client's offer as the organization's `offerDetails` fact. A Member not assigned to that client can then open the run and read the fact. It is the only starter that drops the client | Proven | Before any client work; 05, 08 |
| **G1** | **The lead sees a different proposal from the one approved.** Editing a proposal makes it wait again (correct), but the page still shows the first version's words and price after the new one is approved. In the test the approved version says $10,000 and the page says $4,500 | Proven | 14 |
| G2 | Acceptance records a name and a time, not which version was accepted | Proven | 14 |
| G3 | A proposal link cannot be revoked and does not expire. It stops working only while the proposal is not approved | Read | 14 |
| G4 | A Member is refused at the approvals queue but can decline the same draft on its asset page. The permissions table (`organizations-and-clients.md` 4.3) covers approving, not declining, so intent is unclear | Proven | 04, 14 |
| G5 | Five Dealmaker tables are outside the shared client guard, and the existing sweep test seeds none of them | Proven; no leak found | 08 |
| G6 | `assets.list` cannot filter by `landingPage` or `pageTeardown`: its list of kinds omits them (`convex/assets.ts:45`) | Read | 05, 06 |
| G7 | No channel strategy skill, and channel requests are asked about or misrouted | Proven | 07, 19 |
| G8 | Skills have no version, and a run stores only the slug, so history cannot say which prompt made it | Read | 04, 05 |
| G9 | `runs.start` starts any registered skill for any Member, including hidden ones, and including industry trends while its switch is off. Credit caps still apply; the budget confirmation is skipped | Proven | 04, 07 |
| G11 | A Member switched off from the organization's own work can still start it with `runs.start`. They cannot open the result, but it spends credits | Proven | 04 |
| G12 | The catalog sync deletes any `skills` row, and retires any `agents` row, that the code catalog does not name | Proven | 04 |

## 9. Tests added in this phase

`convex/engineeringOs.baseline.test.ts`, 17 tests, all synthetic and offline: the registry and its ids (4),
the public run door (3), the channel request (2), call review to acceptance (4), and client boundaries (4).
Tests whose names start with "Gap" hold today's behaviour. The phase that closes the gap changes the test.
