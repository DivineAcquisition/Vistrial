# Engineering OS: Selestial reuse matrix

Phase 02 audit. Nothing was copied.

| | Vistrial (write target) | Selestial-AI (read only) |
|---|---|---|
| Commit read | `80881af38cd842af25584592bdbaa5cbac0b3fe6` plus the Phase 01 commit | `b3c5adee65ed160194a1dc7a85a61a4726bf6cf3` (`main`) |
| Path prefix below | `V:` | `S:` |
| Next.js / Convex | 16.4.2 / 1.47.0 | 16.4.6 / 1.51.2 |
| Same in both | React 19.2.8, Tailwind 4.3.3, Base UI 1.7.0, Phosphor 2.1.10, Motion 13.2.0, `@/*` → `src/*`, shadcn `radix-nova`, npm | |
| Only here | Tabler, Lucide, Radix avatar, day picker, react-pdf | `@xyflow/react` 13.1.0 and `@dagrejs/dagre` 3.1.5 (both MIT), Stripe |
| Type | Inter **Display**, `src/lib/fonts.ts` | Inter text cut, `src/lib/fonts.ts` |
| Sign-in and data | Clerk with Convex, `src/components/providers/app-providers.tsx` | Clerk with Convex, `src/components/app/providers.tsx` |
| Tenant | `workspaceId`, then an optional **`clientId`** | `companyId` only |

**The two apps share an ancestor.** 18 of the 21 `src/components/ui` files they have in common are the same or
differ by at most six lines. Vistrial's set is larger (about 16,000 lines against 5,100). So the foundations are
mostly here already. What Selestial adds is above them: how a decision is explained, how a run is replayed, how a
missing figure is shown.

## 1. Two rules that apply to every row

**L1. Licence. Copying is blocked until the owner confirms it.** Neither repository has a licence file at its
root. Both belong to the DivineAcquisition organization, so permission is probably a formality, but the brief
says an unknown licence blocks copying. One written line from the owner clears every row marked L1. Writing
our own version from a described behaviour is not blocked. `S:src/components/ai-elements` is the exception: it
is Apache-2.0 and must travel with its `LICENSE` and a note of changes.

**L2. No Selestial server function transfers as it is.** They check a company, a role and an area
(`S:convex/lib/builders.ts`, `companyQuery` at 190, `areaBuilders` at 349). There is no idea of "a client of
this company that this member may not see". Behind Vistrial's screens they would leak between clients.

## 2. Candidates

Effort: S under a day of review, M a few days, L more. "Reached from" was worked out from imports, starting at
each `page.tsx` and `layout.tsx`, not from names.

| # | Candidate (source) | Reached from | Vistrial today | Destination | Disposition and why | Depends on | Data boundary | Effort / risk | Verify by | Phase |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Workflow engine: `S:convex/lib/workflows/custom/engine.ts` (`advance`, `settle`, `conditionTruth`), `types.ts` | `/app/workflows/[workflowId]` | None | `V:convex/lib/simulation/` | **Adapt.** Pure, no database or clock. Ran in a scratch copy on Vistrial's versions with a Meridian catalogue | `S:convex/lib/time.ts`, `availability.ts`, a catalogue we write | None: facts are passed in | M / medium | Its tests, plus the Meridian cases | 12 |
| 2 | Test runner: `custom/simulate.ts` (`testWorkflow`), `custom/check.ts` (`checkDefinition`) | Same | None | Same | **Adapt.** See 3.2 for the empty pass it can give | #1; replace `messageDesign.ts` | None | M / medium | A test that fails if a case never reaches its step | 12 |
| 3 | Measured or not: `S:convex/lib/metrics/result.ts` (`MetricResult`, `withoutValue`), `change.ts` (`computeChange`) | `/app/reports`, `/app` | `V:convex/lib/dealmaker/proof.ts` returns bare numbers | `V:convex/lib/metrics/` | **Adapt.** Eight states, so zero is never confused with missing. Add `currency` and `asOf` | None | Carries no value when restricted | S / low | Its 251-line test file; a source outage test | 23 |
| 4 | Decision card: `S:src/components/app/overview/decision-card.tsx` (`DecisionCard`) | `/app/approvals`, `/app` | `V:src/components/briefing/briefing-feed.tsx` (`ApprovalBlock`) | Extend `ApprovalBlock` | **Adapt the words, not the file**: "Approving authorizes", "If you wait", a deadline | New fields on the approval (contract 3) | Read through `approvals.waiting` | S / low | Story at 390 and 1440 | 06, 14 |
| 5 | Hold to approve: `S:src/components/app/hold-button.tsx` (`HoldButton`) | 41 routes | Typed word for restricted CRM steps | `V:src/components/ui/hold-button.tsx` | **Adapt, L1.** 105 lines, only an icon and `cn`. Restyle `icon-gradient`. It prevents slips; it is **not** a permission | None | None | S / low | Keyboard and pointer test | 06 |
| 6 | Steps taken: `S:src/components/app/operation-progress.tsx` (`OperationProgress`) | `/app` | `V:src/components/runs/step-list.tsx` (`StepList`), on the run page only | `V:src/components/ui/operation-progress.tsx` | **Adapt, L1.** 41 lines. Shows only recorded steps, never a percentage | None | Steps passed in | S / low | Story | 06, 15 |
| 7 | Saving drafts: `S:src/components/app/setup/autosave.ts` (`SaveQueue`), `save-indicator.tsx` (`SaveIndicator`, `saveLook`) | `/app/setup` | Forms save on submit | `V:src/lib/drafts/` | **Adapt, L1.** The conflict rules are the value. Its `Patch` type is Selestial's own form, so make it generic. Key storage by user, organization **and client** | A revision number on the record | **Risk:** drafts sit in browser storage | M / medium | Its tests, plus client switch and sign-out | 08 |
| 8 | Collapsed sidebar: `S:src/components/app/sidebar-rail.tsx`, `sidebar-state.tsx` | Every page | `V:src/components/shell/journey-sidebar.tsx`: fixed width, no collapse | Inside `journey-sidebar.tsx` | **Rebuild** the collapse only. Theirs is drawn from Selestial's departments, plans and locks | None | Remember per user and organization | M / medium | Links, badges and keyboard at both widths | 06 |
| 9 | Phone drawer: `S:src/components/app/shell.tsx` with `S:src/components/ui/sheet.tsx` | Every page | `product-shell.tsx`: a panel over a bottom bar, with no focus trap | `product-shell.tsx` with `V:src/components/ui/sheet.tsx` | **Keep Vistrial's file**, already here (six lines differ) and unused | None | None | S / low | Focus and Escape at 390 | 06 |
| 10 | Agent progress: `S:src/components/app/agent-workspace/execution-view.tsx` (`ExecutionPlan`), `execution.ts` (`phaseOf`) | `/app/agents` layout | `V:src/components/work/work-shell.tsx` (`RunningNow`) | `V:src/components/agents/` | **Rebuild** over `agentRuns` and `runSteps`. The phases are worth keeping; the run shape differs | Phase 04 registry | Runs hidden by the client guard | M / medium | Failed, stopped and waiting runs | 07 |
| 11 | Draft, test, publish: `S:convex/lib/workflows/store.ts` (`writeDraft`, `publishable`) | Workflow pages | Asset versions, no test step | New functions with `workspaceMutation` | **Rebuild** (L2). The rule to keep: publishing needs a passing test of **exactly this version** | New tables | Must carry `clientId` | M / high | Stale version and two-editor tests | 12, 16 |
| 12 | Playback: `S:src/components/app/workflows/studio/test-panel.tsx` (`TestPanel`) | `/app/workflows/[workflowId]` | None | `V:src/components/simulation/` | **Adapt, L1**, after #1 and #2 | #2 | A result passed in | S / low | Story, reduced motion | 12 |
| 13 | Workflow canvas: `S:src/components/app/workflows/studio/canvas.tsx`, `editor.tsx`, `inspector.tsx`; `S:src/components/ai-elements/` | Same | None in use. `V:src/components/work/board-canvas.tsx` is for offers | — | **Defer.** Needs two new packages. `outline.tsx` gives the same information as a list | xyflow, dagre | Same as #11 | L / high | — | After 16 |
| 14 | Conversation layout: `InboxFrame` and `ConversationRow`, under `S:src/components/app/screens/` | One route | `V:src/components/work/comms-tab.tsx`: lanes of drafts, no threads | — | **Defer.** Vistrial keeps no message bodies by design (`crmActivities` is "facts only"), and `V:src/lib/architecture.test.ts` forbids a messaging surface by Selestial's name for it, in code and in these documents | A decision to store conversations | **High:** clients' private messages | L / high | — | Not scheduled |
| 15 | Trend chart: `S:src/components/app/performance/trend-chart.tsx` (`TrendChart`) | `/app/reports`, `/app` | `V:src/components/ui/chart.tsx`, used by nothing | `V:src/components/metrics/` | **Defer, then adapt, L1.** No chart package; keyboard and table built in. Colours are Selestial's | #3 | Series passed in | S / low | Table matches the drawing | 23 |
| 16 | Dashboard: `S:convex/performance.ts`, `performance-screen.tsx` | `/app/reports` | `V:convex/dealmakerProof.ts` | — | **Rebuild.** Visits, crews and plans throughout. See 3.3 | #3 | Per figure | L / high | — | 23 |
| 17 | Standing rules: `S:convex/approvalRules.ts` (`keepAvoidRule`) | `/app/approvals` | None | — | **Keep in Selestial.** Its only rule is "do not propose this cleaner for this customer" | — | — | — | — | — |
| 18 | Approval queue: `S:convex/approvals.ts` (`decide`, `decideMany`, `expireDue`) | `/app/approvals` | `V:convex/approvals.ts`, `V:convex/lib/approvals.ts` | — | **Keep Vistrial.** See 3.1 | — | — | — | — | — |
| 19 | Action levels: `S:convex/lib/permissionCatalog.ts` (`LEVELS`) | Agent playbooks | `V:convex/lib/dealmaker/autonomy.ts` (`decideSend`) | — | **Keep Vistrial.** Levels such as `execute_and_report` let an agent act unasked | — | — | — | — | — |
| 20 | Form controls: `S:src/components/ui/selection/`, `ui/fields/` | 224 routes | Checkbox, combobox, select, switch, number field and date picker in `V:src/components/ui/` | — | **Keep Vistrial.** Two sets of the same control would drift | — | — | — | — | — |
| 21 | Density and elevation tokens: `S:src/app/globals.css` | Every page | Control heights, palette and motion in `V:src/app/globals.css` | — | **Keep Vistrial's** look. Add a token only when an adapted piece needs it | — | — | — | — | 06 |
| 22 | Setup screens: `S:src/components/app/setup/flow.tsx`, `checklist.tsx`; `activation/home.tsx` | `/app/setup`, `/app` | `V:src/components/onboarding/` | — | **Keep Vistrial**; #7 is the transferable part. Selestial's steps are about hiring and visits | — | — | — | — | 08 |

**Must stay in Selestial:** the cleaner callout sequence and everything it calls, crews, visits, dispatch, service
prices, hiring, the company-made workflow catalogue (`S:convex/lib/workflows/custom/catalog.ts`), agent names and
portraits, brand colours, its illustrations, and every company's records.

## 3. The seams that needed a closer look

### 3.1 Approvals

| Question | Selestial | Vistrial |
|---|---|---|
| Who decides | Owner or Manager; the Owner can route an action to named people (`mayDecide`, `S:convex/lib/controls/readiness.ts:233`). Prices and money: Owner only | Owner or Admin; Owner only where marked (`requireDecider`, `V:convex/lib/approvals.ts:51`) |
| Who executes | `applyDecision`, in the same step, after re-checking | `carryOut` (`V:convex/approvals.ts:110`). A CRM change is then sent once by `crmActions.execute` |
| What ends it | `decideBy` passes and it expires (`expireDue`, `S:convex/approvals.ts:296`) | CRM proposals expire after 24 hours. **Drafts, tasks and proposals never expire** |
| Bound to a version | Runtime proposals and workflow steps | **No.** `decide` takes an approval id. A new version made while it waits is what gets approved |
| Remembered preference | Only makes an agent propose less. It grants nothing | One: an Owner can let reminders, confirmations and promised items go without a fresh approval (`approveByStandingSwitch`, `V:convex/crmActions.ts:329`) |

**The interface can transfer without a permissive rule**, because the card only displays fields. What must not
come with it is `S:convex/lib/permissionCatalog.ts`. Vistrial's own switch **cannot approve a proposal**:
`decideSend` sends anything of the price kind, or containing a price, to a person
(`V:convex/lib/dealmaker/autonomy.ts:63`), and the proposal email is filed as the price kind. Keep it that way,
and never add a deployment or proposal kind to `LOW_STAKES`.

### 3.2 Simulation

Selestial has two simulators. Only one is reusable.

`S:convex/lib/workflows/simulate.ts` is **the cleaner callout**. Unsafe to reuse, because it imports:

| Import | What it is |
|---|---|
| `../dispatch/coverRule` | Offer limits, deadlines, alert words, the customer update draft |
| `../dispatch/eligibility` | Which cleaners may take a visit |
| `../dispatch/sms` | Real text wording for offers and confirmations |
| `../messagingBilling/segments`, `rates` | What texts cost |
| `../messaging/policy` | Quiet hours |
| `./callout` | The callout's settings |

`authoring.ts` ties chat to five named cleaning workflows, so it stays too.

`S:convex/lib/workflows/custom/` holds the ideas worth taking:

- **Clock:** time is a number passed in, and jumps from one wait to the next.
- **Trace:** each step taken, when, in words (`Trail`).
- **Three answers:** yes, no and **not known**. Not known never counts as no.
- **Rules kept:** `broken` lists each promise the run did not keep.
- **One evaluator** for the test and the real run, so they cannot disagree.

*Tested here, in a scratch copy outside the repository:* 124 of Selestial's own tests for these files, its metrics
and its autosave pass on Vistrial's installed versions. With `catalog.ts` replaced by three Meridian facts and two
actions, and `engine.ts` changed only in its import paths:

| Case | Result |
|---|---|
| Ordinary report | One approval, then finished |
| Duplicate arrives before release | "It was approved, but a reason to stop came first." Not released |
| Deadline missing, or not known | Handed to a person |
| Approval denied | "A person said no, so nothing went." |
| Nobody answers | "Nobody approved it in time, so nothing went." |
| Messages and network requests, all cases | 0 |

**A trap found on the way.** With the first fixture the result was also `passed: true`, but the denial case had
stopped at the missing deadline and never reached an approval. `passed` means "nothing broke", not "the case was
exercised". Phase 12 must assert that each case reaches the step it is about.

**Isolated fixture:** a definition, a catalogue and facts, all plain data in a test file. No Convex, no provider,
and a network stub that fails the test when called.

### 3.3 Figures

`S:convex/performance.ts` measures visits, crews and recurring plans. Vistrial has none of those, and **no record
of payments, invoices or delivery hours**. These are the figures Vistrial could show honestly:

| Figure | Kind | Authoritative event | Denominator | Window | Who | When it cannot be known |
|---|---|---|---|---|---|---|
| Open pipeline | **Forecast** | `crmDeals`, status open, `value` | — | As of the last CRM read | Members, for clients they may see | No CRM: not set up. Failed read: incomplete, with its time |
| Won value | **CRM's claim** | `crmDeals`, status won, `lastStatusChangeAt` | — | Period | Same | No change date: left out and counted |
| Proposals accepted | Count | `proposals.acceptedAt` | `proposals.sharedAt` in the period | Period | Same | None shared: no rate, not 0% |
| Signed value | **Signed** | **None.** The price is text and no version is recorded (G2) | — | — | — | Unavailable until 14 |
| Collected cash | **Cash** | **None** | — | — | Owner, Admin | Unavailable. Never shown as $0 |
| Ad spend | Cost | `metaAdSnapshots.totals.spend` | — | The snapshot's own range | Owner, Admin | Not connected, or stale by `syncedAt`. Organization level only |
| AI cost | Cost | `agentRuns.costCents`, by `clientId` | — | Period | Owner, Admin | Measured; can be a true 0 |
| Delivery cost, margin | Cost | **None** | Signed value | — | Owner, Admin | Unavailable until 13 and 15 |
| Capacity target | **Estimate** | A person's inputs: 5 × (5 − 1) × $35 × 52 = $36,400 a year | — | Year | As the engagement | Always labelled a target |
| Realized savings | Result | **None** | Target | — | Same | "Unverified" until measured |

Forecast, signed and cash are never added together or shown on one axis. `V:convex/dealmakerProof.ts` reads the
first two today.

### 3.4 Growth paths to protect

Traced and tested in Phase 01 (`inventory.md`, sections 6 and 7; `convex/engineeringOs.baseline.test.ts`).

- **Strategist** can prepare channel-tagged offer changes. It **cannot prepare a channel plan** (G7).
- **Discovery to reviewed proposal works**: Calls tab → `callReviews.request` → `proposals.request` → approval →
  share. The price comes from the Offer folder (`V:convex/skills/proposalArchitect/`), and sending is separate.
- `V:src/components/work/review-view.tsx` (`ReviewView`) hosts the proposal panel. Moving it breaks the only way
  into a proposal.

### 3.5 Candidates that write

| Candidate | Isolation there | Retry | Side effects | Smallest piece to take |
|---|---|---|---|---|
| Approval decisions (18) | Company, role, routing | A second decision is refused | Texts, bookings, payments | The card's layout |
| Drafts and publishing (11) | Company, area | The version must match | Changes live agent settings | `ChangeList`, `S:src/components/app/workflows/studio/changes.tsx` |
| Autosave (7) | Company, person | One save at a time; edits kept | Browser storage and a server draft | `SaveQueue`, `SaveIndicator` |
| Conversations (14) | Company | Outbox | Real texts and email | `InboxFrame` |
| Saved views and goals (16) | Company | Last write wins | None outside | None |

Looking alike does not mean sharing data. A Selestial "client" is a household or office whose rooms are cleaned.
A Vistrial client is a business served.

## 4. What was not verified

- **Selestial was not run.** Its screens are judged from source. The screenshots in its `docs/screenshots` are
  older than the commit read (its approvals page has changed since), so they are not evidence of today's look.
- Vistrial's Strategist and Briefing were rendered at 390 and 1440 from their offline story pages, with no
  sideways scrolling. The signed-in app was not opened.
- Planned in Selestial, not to be mistaken for working screens: Search (`S:src/lib/app/navigation.ts:165`). Old
  addresses such as `/app/insights`, `/app/decisions` and `/app/agents/workflows` only redirect.
- Present in Vistrial but used by nothing: `ui/sidebar.tsx`, `ui/drawer.tsx`, `ui/chart.tsx`, `ui/data-table.tsx`,
  `ui/context-menu.tsx`, `ui/aceternity-sidebar.tsx`. Prefer these over importing another.
