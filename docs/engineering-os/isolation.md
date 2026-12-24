# Engineering OS: isolation

Built in Phase 03. It can only ever show invented data.

**On the live site it is on, for Platform Admins** (the owner's decision, 2026-12-24, replacing "never in production" from
Phase 03: it is the owner's own tool, and they could not see it). Everywhere else it is off unless someone turns it on for one
development deployment.

**What did not change:** rows 4 to 10 below hold there exactly as anywhere. A real organization does not carry the seed's marker, so
Engineering OS cannot open one, whoever asks. Section 2 holds too: nothing in the example can be sent, run or charged.

**To turn it off on the live site, at once:** set `ENGINEERING_OS` to `off` on the live Convex deployment. No release is needed.
(Set it in Vercel too and the pages are missing after the next deployment.)

**The example keeps itself there.** `engineeringOsFixtures.ensureLive` runs every 10 minutes. It plants the example for the owner
once, opens it for the first 72 hours with a logged grant, and replaces it when a release brings a new `FIXTURE_VERSION`. It
removes nothing but a marked example with nothing unexpected in it, and does nothing on any other deployment. What you changed
in the example goes with the old version.

- Page: `/admin/os`, on the team's address (`address.md`)
- Way in: a row on the admin desk, and a link in the app's sidebar for the Vistrial team
- Screenshots without signing in: `/dev/engineering-os?state=operator` (development server only)

## 1. Who gets in

Every row must hold, on every call. Anyone refused sees only "Not found."

| | Condition | Read from | Refused as |
|---|---|---|---|
| 1 | The deployment is the live one (then rows 2 and 3 do not apply, only `off`), a person's own machine (`http://127.0.0.1:<port>`) or the one named development deployment (`DEV_DEPLOYMENT_URL` in `convex/lib/authIssuers.ts`) | The address Convex gives a deployment about itself. No setting can claim it | `not_development`, `deployment_unknown` |
| 2 | `ENGINEERING_OS` is exactly `development` | Convex setting | `flag_off`, `flag_invalid` |
| 3 | `ENGINEERING_OS_DEPLOYMENT` is this deployment's own address | Convex setting, compared with row 1 | `pair_mismatch` |
| 4 | The workspace carries the seed's marker, at this version, and is not archived | `workspaces.synthetic` | `workspace_not_synthetic`, `fixture_version`, `workspace_archived` |
| 5 | The person is an active member, and active on its account | `members`, `accountMembers` | `not_a_member`, `not_on_account` |
| 6 | The person is a Platform Admin, with a second factor on this session where the deployment asks for one (`address.md`). Support staff are not let in | `staff`, the session | `not_staff` |
| 7 | The person has an open staff grant for this workspace: logged, with a reason, 1 to 72 hours | `staffAccessGrants` | `no_open_grant` |
| 8 | The record is in this workspace, for a client they are assigned to | The client guard | `record_not_here`, `client_not_visible` |
| 9 | To **change** the example: staff role `platform_admin` | `staff.role` | `not_an_operator` |
| 10 | For **background work**: row 9, and nothing paused or halted | `workspaceControls`, `platformControls` | `agents_paused`, `platform_halted` |

**Decisions worth knowing**

- **No new permission was invented.** Rows 6 and 7 are the Vistrial team's existing access. A workspace Owner or
  Admin does not get in, and neither does an email domain.
- **The web server applies rows 1 to 3 too**, about the backend it is built for, and pairs the
  live site only with the live backend. That only decides what is drawn. A preview must name the development backend in
  both settings; a preview address or `NODE_ENV` proves nothing.
- **The platform halt keeps its meaning.** It stops agent work, not a person's own click, as elsewhere in Vistrial.
- **Time running out** does not re-run a Convex query, so the page also clears itself when the grant ends.

## 2. What cannot leave

A synthetic workspace refuses every ordinary change at the shared builders, so nothing in it can reach a model,
a real person, a CRM or a bill.

| Way out | Stopped by |
|---|---|
| Any ordinary change, and any action, Owner included | `refuseReadOnly` and `actionFor` in `convex/lib/builders.ts` |
| Agent runs, however started | `startRunFor` in `convex/runs.ts`, the only door to paid work |
| Hourly alerts | `briefing.sweep` skips it. The weekly plan and trend posts are off, and could not start a run |
| Billing | An account of its own that matches no billing customer |
| Email | Its people have no address on file |
| Connecting an account or inviting someone | Everyone in it is a Member |
| Being seen when switched off | `requireMember` treats it as missing |
| Being mixed with real organizations | `organizations.mine` never lists it in the app |
| The scheduled jobs | Each acts only on a connection, a setting or a shared link. The example has none (looked at one by one, 2026-12-24) |

Still possible: a person's own notes, collections and preferences, which reach nobody.

Two tables changed, both by adding: `workspaces.synthetic` (optional) and `engineeringOsFixtures` (new, and inside the
client guard). No migration.

## 3. Code

| Piece | File |
|---|---|
| Rows 1 to 3 | `convex/lib/engineeringOs/environment.ts`; web side `src/lib/engineering-os/environment.ts` |
| Rows 4 to 10 | `engineeringOsDecision` in `convex/lib/engineeringOs/access.ts` |
| Page's functions | `capability`, `overview`, `markReviewed` in `convex/engineeringOs.ts` |
| Background guard | `queueTicket`, `mayRun` in `convex/lib/engineeringOs/dispatch.ts`. Nothing is scheduled yet |
| Invented data | `convex/lib/engineeringOs/fixtures.ts` (`FIXTURE_VERSION`) |
| Commands | `convex/engineeringOsFixtures.ts` |
| Tables a reset must check | `convex/lib/engineeringOs/dependents.ts` |
| Screen | `src/components/engineering-os/` |

## 4. Commands

`<target>` is the deployment's own address. All three refuse when it is not, or when rows 1 to 3 do not hold.

```sh
npx convex run engineeringOsFixtures:seed    '{"target":"<target>","operator":"<user id>","reader":"<another user id>"}'
npx convex run engineeringOsFixtures:inspect '{"target":"<target>"}'
npx convex run engineeringOsFixtures:reset   '{"target":"<target>","fixture":"meridian"}'
```

| | Meridian | Harborline |
|---|---|---|
| For | The page | The isolation check. Nobody can sign in to it |
| Records, operator only | 8 | 8 |
| Records, operator and reader | 59 | 23 |

- `reader` is optional. Both people must already belong to an ordinary organization on that deployment.
- **Seeding twice** changes nothing and answers `unchanged`.
- **Reset only previews.** It lists each record and gives a confirmation such as `remove 59 meridian records`. Run it
  again with `"confirm":"remove 59 meridian records"` to remove exactly those. A second time removes 0.
- **Reset refuses** when a record moved, is missing or was added by someone, or when the marker does not match. It
  never goes by name.
- **Kept on purpose:** the audit log, staff grants, and when people last visited. The preview lists them.

## 5. Walkthrough

### On the command line, on your own machine

Works today; no account needed. `npx convex dev` offers to run locally: choose that.

1. `npx convex dev`, and leave it running. Its address is `http://127.0.0.1:3210`.
2. Seed: refused, `flag_off`. That is the default.
3. `npx convex env set ENGINEERING_OS development`
   and `npx convex env set ENGINEERING_OS_DEPLOYMENT http://127.0.0.1:3210`
4. Seed, inspect, reset as above. The people must exist first.

The browser cannot use a local backend: the site's security policy allows only Convex's own addresses, and
sign-in needs Clerk.

### In the browser, on the shared development deployment

**To open it at a web address instead, see `development-site.md`.** To run it on your own computer:

1. Set up sign-in as in `docs/rebuild/clerk-dev-setup.md`. The account needs two-factor on.
2. Push this branch to the development deployment (`npx convex dev`). It adds a table, two indexes and an optional field.
3. In the Convex dashboard, development deployment, Settings, Environment Variables: `ENGINEERING_OS` =
   `development`, `ENGINEERING_OS_DEPLOYMENT` = that deployment's address.
4. Put the same two lines in `.env.local`, next to the development keys. Restart `npm run dev`.
5. Once: `npx convex run staffAdmin:enroll '{"userId":"<your user id>","role":"platform_admin"}'`
6. Seed with your user id as `operator`.
7. Open `/admin` and choose **Engineering OS**. Say what you are working on and press **Open for 4 hours**.
8. The example shows. Press **Mark as reviewed** and reload: it stays.
9. Sign in as someone who is not on the team and open `/admin/os`: "Not found."

Neither setting is a secret. Never paste a key into a chat or this repository.

**Changed settings.** In Convex they count on the next call, and an open page clears by itself. The web server
reads them when it starts: restart `npm run dev`, or redeploy a preview.

## 6. Turning it off

1. To remove the fixtures too, reset both **first**. Reset needs the switch on.
2. Remove `ENGINEERING_OS` in Convex. The page, its data and both synthetic workspaces are gone at once, and any
   background work already queued is refused by `mayRun` with the reason `flag_off`.
3. Remove both lines from `.env.local` and restart.
4. Check: `npx vitest run convex/engineeringOs.baseline.test.ts`. These are the Phase 01 tests, unchanged.

To take the code out, revert the commit. The new table and field can stay empty.

## 7. Acceptance

`convex/engineeringOs.test.ts` unless named. Every test there fails on any network request. "Local run" means the
real Convex backend on this machine, with invented identities, and a real browser drawing the real page.

| Case | Result | Test | Local run |
|---|---|---|---|
| Flag absent, false or invalid | Pass: no entry, data, write, seed or reset | "the flag and the environment" (3) | Seed refused; open page cleared |
| Production or mismatched backend, flag on | Pass | Same (3); `page.test.tsx`; `environment.test.ts` | Wrong target refused |
| Anonymous or unauthorised | Pass: "Not found." each time | "refuses everyone else" | Anonymous, outsider, member without staff, no second factor |
| Authorized member | Pass: own client only | "shows the operator and the reader" | Seen in the browser |
| Member without operator rights | Pass: reads, cannot change. Seed and reset cannot be called from any browser | Same | — |
| Workspace A asks for B's record | Pass: nothing shown or changed | "never shows or changes another workspace's record" | Switching shows "Not found." |
| Review, then reload | Pass: one row and one audit entry | "marks the right example once" | Kept after a reload and a backend restart |
| Switch, sign out, revoke, grant ends | Pass | "ends when the grant…" | All four, on an open page |
| Queued, then switched off or revoked | Pass: no effect, 11 reasons | "background work" | — |
| Platform halt | Pass | "leaves the platform halt meaning what it did" | — |
| Seed twice, reset twice | Pass: 11 and 8, then 0. Same-named stranger kept | "seeding and resetting" | Same |
| Missing backend or settings | Pass on the page. The app shell too, see below | `view.test.tsx`, `page.test.tsx` | Stopped backend: says so, shows nothing, returns by itself |
| Whole session, outside calls | Pass: 0 | Every test | Browser spoke only to this machine |
| Every ordinary change and action refused | Pass, including any added later | "refuses every ordinary change" | A write, a run and an action |
| Sales work with the feature off | Pass | `engineeringOs.baseline.test.ts` (17), unchanged | — |

**Pending:** signing in with Clerk on the shared development deployment. Nothing was deployed there.

**No settings at all:** every `/app` page used to fail with an error page. Fixed afterwards: the app says "Vistrial
isn't connected here" and draws nothing else (`src/components/shell/app-frame.tsx`).

**Ordinary previews cannot open it:** they have neither the settings nor development sign-in. One branch can, see
`development-site.md`.

## 8. For Phase 04

- **Access:** use `engineeringOsDecision`. Add an action name to `EngineeringOsAction` for anything new; do not write a
  second check.
- **Writes:** `workspaceMutation` with `syntheticToo: true`, for Engineering OS's own tables only. The sweep test names
  every function that has it, so a new one must be added there on purpose.
- **Background work:** `queueTicket` when queued, `mayRun` first thing in the job.
- **New tables** with a `workspaceId`: add them to `WORKSPACE_TABLES` and, with a `clientId`, to the client guard.
- **Fixtures:** extend `FIXTURES`, raise `FIXTURE_VERSION`, and add each new record to the manifest in `plant`.
- **Keep passing:** `convex/engineeringOs.test.ts` and `convex/engineeringOs.baseline.test.ts`.
