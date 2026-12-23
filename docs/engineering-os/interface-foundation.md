# Engineering OS: interface foundation

Phase 06. The workspace shell, the Agents & Skills pages as the pattern for the rest, and a few pieces for showing
results. Drawn for the Vistrial team, and for anyone where Engineering OS is switched on. **Customers keep the layout
they have.**

## 1. The switch

In development the server decides (`webEnvironment`, `src/lib/engineering-os/environment.ts`) before anything is drawn.
On: `WorkspaceShellLayout`. Off: the older shell (`ProductShellInner`).

**The Vistrial team gets the layout in production too** (the owner's decision, 2026-12-23). `organizations.mine` says whether
the signed-in person has a `staff` row, and `src/components/shell/layout-choice.tsx` picks the layout. They may go back with
*Use the older layout*, which this browser remembers. There, nothing about Engineering OS is asked for or drawn: Agents &
Skills stays in development.

Either way it chooses a layout. It gives nobody access: every page and function still checks who is asking. Whether
**Agents & Skills** is offered is the backend's answer for that person in that workspace.

## 2. Where everything is

One list draws the sidebar, its narrow rail and the phone's drawer: `src/lib/shell/navigation.ts`. "Same as before" means
the page's own rules, which this phase did not touch.

| Group | Label | Address | Who | With the switch off |
|---|---|---|---|---|
| Main | Dashboard | `/app` | Same as before | Home |
| | Approvals & briefing | `/app/briefing` | Same as before | Briefing |
| | Tasks | `/app/tasks` | Same as before | Tasks |
| | Calendar | `/app/agents/sales-conversion/work/calendar` | Where Dealmaker is live | Under Dealmaker |
| Management | **Agents & Skills** | `/app/engineering-os/library` | Backend says yes | Missing page |
| | Clients | `/app/clients` | Same as before | In the client picker |
| | Settings | `/app/settings`; also `/app/controls`, `team`, `profile`, `connections` | Same as before | Same |
| | Billing, Usage | `/app/billing`, `/app/usage` | Same as before | At the foot |
| Growth | Strategist, Dealmaker, and their pages | `/app/agents/...` | Same as before | By customer journey |
| | Customers, Chats | `/app/leads`, `/app/chats` | Same as before | Library |
| Consulting | Example engagement | `/app/engineering-os` | Backend says yes | Missing page |
| Engineering | Nothing works yet, so it is not drawn | | | |
| Intelligence | Research sessions, Evidence | `/app/research`, `/app/evidence` | Same as before | Library |
| | Reports, Run history | `/app/assets`, `/app/runs` | Same as before | Pages with no link |

**Left out on purpose:** `/app/day` (a placeholder), and four old addresses that lead into Settings. There is no messages
page and no separate approvals page to link to: approvals are decided in the Briefing. The planned product agents
(Starter, Keeper, Expander, Operator) are linked from the library. Marketer has its row there.

`/app` works, so it stays the landing page and nothing is redirected to the library. Sign-in, onboarding, public proposal
pages and the admin site do not use this shell.

A test checks that each link is a page that exists, that no page is forgotten without a reason, and that exactly one
place is current.

## 3. Agents & Skills

| Page | Address under `/app/engineering-os/library` |
|---|---|
| The list | `?view=skills`, `show=archived`, `group=`, `state=` |
| An agent. One layout for all of them | `/agents/<id>` |
| One version of a skill | `/skills/<slug>/<version>` |
| A finished result | `/results/<id>` |
| A share or transfer | `/transfers/<id>` |

- **Filters are in the address**, so links, refresh and Back keep them. **The search text is not**, and is written nowhere:
  it lasts while the library is open and is gone after a refresh or a change of workspace.
- **Coming back** gives the same filters, search, scroll and row.
- On a wide screen a row opens beside the list, with a link to its full page. Below 1024 it opens the page.
- The list is asked for once and kept while moving between these pages.
- **A fault is not an empty list.** "Not found", "could not be loaded" with *Try again*, and "Nothing matches" are different.
- An agent's page: latest result and the next step, what it can do, recent work, then controls apart from the rest.
  A button to run is offered only when it would work now.

## 4. Look

Tokens are in `src/components/workspace-shell/shell.css`, on `:root` only while the shell is on the page, so menus, drawers
and dialogs have them too. The crest, Inter and the violet are the ones already in use.

| | Value |
|---|---|
| Sidebar, rail, bar | 232, 64 and 56 px |
| Navigation ground, lines | `#f8f8fa`, `#e7e6ec` |
| Text, quieter text | `#33313c`, `#63606d` |
| Chosen, its ground, focus | `#5b47c4`, `#ece9fb`, `#7e67f2` |
| Status words | Amber `#944600`, green `#04694b`, red `#b91c1c` |
| Motion | 150 ms for drawers. None with reduced motion |
| Rows | 36 px, 44 px for a finger |

Titles 24 px, sections 18, body 14 to 15, labels 13. Each has a dark value. **The page's blur when it opens is not used here.**

**Two changes for contrast, in this shell only:** status words and unchosen tabs were 2.9 and 3.0 to 1. All text on
the pages of the library now measures at least 4.5 to 1 in both themes, except the decorative letter in the organization's tile.
Filled buttons keep the product's gradient, with dark text that passes.

## 5. Pieces taken or kept

Selestial was only read. **Nothing was copied**: copying still needs the owner's written word on its licence (`reuse.md`, L1).

| Need | Selestial's | Decision |
|---|---|---|
| Collapsing sidebar | `sidebar-rail.tsx`, `sidebar-state.tsx` | **Written new** for this list. Theirs is tied to their departments |
| Phone drawer | `shell.tsx`, `ui/sheet.tsx` | **Vistrial's** `ui/sheet.tsx`, which was here and unused. It holds and returns the focus |
| Tabs, menus, dialogs, badges, search, loading | Their own | **Vistrial's** |
| Decision card's wording | `decision-card.tsx` | Not needed yet. Phase 14 |
| Hold to approve, steps taken | `hold-button.tsx`, `operation-progress.tsx` | **Waiting** on the licence. Nothing here needs them |

## 6. Pieces for showing a result

`src/components/engineering-os/present/`: a canvas, a figure (value, unit, how sure, source), a comparison, evidence that
opens, and a timeline. In use on the example engagement, transfers and histories. All of them: `/dev/engineering-os/visuals`.

`Blocks` draws a result given as data. There are five kinds with fixed fields, and every word is drawn as text. An unknown
kind or field, or a figure with no source, refuses the whole result. A missing value says so and is never zero.

The reporting example shows 25 hours a week today, 5 targeted, 20 that could be released, and
20 × $35 × 52 = **$36,400, "Estimated capacity value"**, with "Cash savings unverified."

### The boundary for a client's copy (Phase 10)

**No client-facing page was made.** When one is:

- The **server** builds a new object from a list of allowed fields. It never sends the internal record with parts hidden.
- Never in it: internal costs and margins, negotiation notes, transcripts, prompts, raw traces, other clients' records.
- It names the exact version of the case, brand kit and asset, and goes through `readBlocks` before it is drawn.
- Hiding a field with CSS, or leaving it out of a component, does not count: whatever is sent can be read.

## 7. Walk through it

Set up and sign in as in `isolation.md`, section 5.

1. **Agents & Skills.** Choose *Growth*, then search "channel". Only Strategist is left.
2. Open **Strategist**, then *Open the full page*. Its skills are listed with their versions.
3. Under **Latest result**, open *Example channel plan*: LinkedIn beside paid ads.
4. *Agents & Skills* in the trail. The filter, the search and the row are as you left them.
5. As an operator: Strategist, *Archive*. Read what stops, then *Go back*. Nothing has changed.
6. As a reader: the same page says that changing it takes an operator, and has no buttons.

Without signing in: `/dev/engineering-os/library`, `/dev/engineering-os/shell` and `/dev/engineering-os/visuals`.

## 8. Screens

Invented data only. Before: `screens/06-before-library.png`. After: `06-library-1440.png`, `06-agent-1440.png`,
`06-agent-768.png`, `06-phone-390.png`.

## 9. Gaps

- **Not tried through Clerk.** The browser checks used an invented sign-in in a scratch copy. Settings needs Clerk, so
  its page was not opened there.
- The older pages keep their own look inside the shell. Only the library follows the new pattern.
- Organization names are cut short in the sidebar at 232 px. The full name is in its menu.
- History and recent work show the newest 50. There is no further page to load.
- The example engagement page still lists the 14 roles from Phase 04, which the library now shows better.

## 10. Undoing it

In development, turn the switch off. In production, each person can go back, and removing a `staff` row does it for them. Or revert the commit. No table or field was added. The archive
guard from Phase 05 is separate and stays.
