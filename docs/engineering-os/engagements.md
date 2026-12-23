# Client engagements

Built in Phase 08. One piece of work agreed with one client: the outcome, who owns it, what is in the way, the records behind it
and what the client could be shown. Synthetic workspaces in development only. **Nothing here sends, shares, charges, starts
delivery or changes a CRM.** Clients have no way in.

## 1. What points to what

```text
workspace ─ client ─┬─ engagement ─┬─ link ──→ lead · call review · proposal · brief · document version · source · file
                    │              ├─ milestone ─ criteria ──→ links
                    │              ├─ file (its bytes never get an address)
                    │              ├─ disclosure: one line a client could see
                    │              ├─ event (engineeringOsEvents, with engagementId)
                    │              └─ Director plan (optional engagementId) ─ run ─ attempts
                    └─ everything that existed before, unchanged
```

- **An engagement is not a research project.** `projectId` on `callReviews` and `proposals` still means `researchProjects`, and
  is only followed, to check that the project agrees about the client
- **A link is a pointer.** The record keeps its own client, owner, rules and history. Ending a link keeps the row and an event
- Nothing was linked or created for existing clients. Organization-only records stay the organization's

| Table | Read by |
|---|---|
| `engagements` | `by_client`: a client's engagements |
| `engagementLinks` | `by_engagement`: what is linked now. `by_ref`: whether a record is linked elsewhere |
| `engagementMilestones`, `engagementFiles`, `engagementDisclosures` | `by_engagement` |
| `engineeringOsEvents` | `by_engagement`: the timeline, newest first, filtered on the server before it is cut into pages |
| `engineeringOsPlans` | `by_engagement`: plans made here |

## 2. Who may do what

Every function checks again, from records: the switch, a Platform Admin with a second factor, an open access grant, membership,
and assignment to the client. Everyone refused reads "Not found."

| | Assigned member | Read-only member | Not assigned, support, stranger, other workspace |
|---|---|---|---|
| See clients, engagements, evidence, timeline, preview, file downloads | Yes | Yes | No, and not in any list or count |
| See price and direct costs | Yes | **No** | No |
| Create, change, link, add files, ask Director | Yes | No | No |
| Judge criteria, accept, reopen, move stage, approve a price or a line | Yes (`review`) | No | No |

Being named the owner gives nothing. An owner must be an active member here who may see the client. **Repository policy has no
separate manager role inside a synthetic workspace** (everyone is a Member), so the reviewer is a Platform Admin. Before real
use, decide whether the person who did the work may also accept it.

## 3. What may be linked (`linkStop`, `links.ts`)

| Record | Rule |
|---|---|
| Any | It exists here, the person may see it, and it does not name another client. Linked twice, it is one link |
| Lead | It names no client, so a person's reason is required and kept. The lead rules already in use apply: a Member sees only their own |
| Call review | This client's, finished, and its project agrees. In one engagement at a time |
| Proposal | The same, its review agrees, and **that review is linked first** |
| Document | The approved, current version. A newer one does not replace the link: it is pointed out |
| Brief | A finished run whose plan still matches its digest. One made for another engagement is refused, even for the same client |
| Source | One revision. **The same report twice is one link**, whatever it is called |
| File | Added here |

`candidates` gives these with what is in the way, and chooses none. **Phase 09 reads its sources and call reviews here.**

## 4. Stages and milestones

discovery → scoping → delivery → completed, one step at a time and back; archive from anywhere, and restore to where it was.

- **Delivery needs a linked proposal the client accepted** (`proposals.acceptedAt`). Approving a price inside does not count
- Completed needs every milestone accepted. Archived and completed ones cannot be changed until moved back

A criterion is a condition and its linked evidence. A decision on it holds only for exactly those: a new version, an unlinked
item or a reworded condition makes it "Review again". **It cannot be met on evidence in which a manager said no.** A milestone is
accepted when nothing holds it up, what it waits for is accepted, and every required criterion is met now. Opening it again keeps
who accepted it and on what, and every criterion is judged afresh.

Every decision carries what was read (a revision or digest). If that changed, it is refused with "Read it again".

## 5. What a client could be shown

`clientPreview` and the client's file are built **only** from approved lines whose subject is unchanged since. They hold a title,
the words and a day: no id, name of a person, cost, or title nobody approved.

- May be asked for: the outcome, a milestone, the price, an approved document. Nothing else has a way to ask
- The server writes the price and the document line itself. The price is approved apart from the pricing
- Change what is behind a line and it is hidden until someone approves it again
- No disclosure policy exists for real clients, so nothing real can be shown

## 6. Files

In and out through two signed-in actions (`engagementFiles.ts`). A download asks who is calling at that moment and returns the
bytes. **There is no address of a file anywhere**, so none can be copied. PDF, PNG, JPEG, text and CSV up to 1 MB, checked by
their first bytes. A refused read leaves an audit row with who and when, and nothing about which.

## 7. Pages

`/admin/os/engagements`, `?client=<id>`, `/admin/os/engagements/<id>?view=evidence|delivery|timeline`. The view and the timeline's
filters are in the address. Browser titles say only "Engagement".

## 8. Try it

Reset and seed first (`isolation.md`, section 4). Then, as a Platform Admin:

1. Engagements, Meridian Advisory: two, with different owners. Open **Weekly reporting**
2. It says the manager said no, and that Morgan can clear it. Open **Delivery**: the third criterion cannot be met
3. **Evidence**: Lead 2's report has no deadline. **Link a record**, Lead: it asks why it is this client
4. **Prepare a discovery call**, start it, and come back: the brief is filed here
5. **Preview what they see**: one line, no price. Approve the price line and look again: $10,000, and never the $2,500
6. Open **Proposal follow-up**: none of it is there

Without a browser: `npx vitest run convex/engagements.test.ts`.

## 9. Tests

`convex/engagements.test.ts` (35), `src/components/engineering-os/engagements/engagements.test.tsx` (10), and the sweeps in
`engineeringOs.test.ts` and `archive.test.ts`, which fail when a new function is not accounted for.

## 10. Gaps

- Only synthetic workspaces. Real sales records cannot be linked until the switch covers real clients, which is its own decision
- A lead without a person shows as "A lead with no name"
- Two people named the same in one workspace look the same as owners
- Engagements are not in an organization's download, which belongs to Owners of ordinary organizations
- Accepting a milestone does not ask for a second person

## 11. Undoing it

Turn the switch off: every page is missing and history stays. To remove it, reset the examples, then revert the commit. Remove the
optional fields on events and plans only after the reset, because Convex refuses a schema its rows do not fit.
