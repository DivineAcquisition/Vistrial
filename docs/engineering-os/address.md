# Engineering OS: where it lives

**On the team's address, admin.vistrial.io, under `/admin/os`.** Decided by the owner on 2026-12-23. It was inside the
customer app before (`/app/engineering-os`); those addresses are gone, and never opened in production.

| Address | For | What is there |
|---|---|---|
| app.vistrial.io | Customers and the team | The product |
| admin.vistrial.io `/admin` | The Vistrial team | Opening a customer's organization, form submissions, the platform stop. User management can go beside these |
| admin.vistrial.io `/admin/os` | The Vistrial team | Engineering OS: the example engagement, Agents & Skills |

## Getting in

1. Sign in on **app.vistrial.io**, with an account that is on the team. The team's address has no sign-in of its own: signed
   out, everything under `/admin` answers "Not found." (`src/proxy.ts`). The app's sidebar shows the team an **Admin** link.
2. The server says the person is on the team (`staff`). Everyone else signed in reads the same "Not found." (`StaffOnly`).
   Engineering OS is for Platform Admins.
3. `staff.engineeringOsDesk` lists the workspaces the person could work in. Only synthetic ones, and only where the rules
   in `isolation.md` hold for everything except an open grant.
4. If the workspace is not open yet, the page asks for a reason and a length of time. `staff.openEngineeringOs` makes the
   same logged grant the admin desk makes, for these workspaces and no others. It closes by itself.

Every page's own queries check all of it again. Anyone refused reads "Not found." and how to use another account.

**On the live site it is on for Platform Admins since 2026-12-24** (`isolation.md`). Where it is off, each page is a missing
page, the app has no link to it, and the admin desk says that it is switched off there.

## Two-factor: not asked for now

**The owner's decision, 2026-12-24:** the team signs in as they do on the app. Clerk did not offer two-factor on the live site, so
the old rule shut everyone out. Everything else holds: being on the team is a record only the server can add, opening a customer's
organization still needs a reason and a time, and both are logged.

**What it costs:** one team member's password now reaches the admin desk, and through a logged grant, customers' organizations.
Turn it back on before the team grows or customers' data is worked on there: enable an authenticator app in Clerk, have
everyone set it up, then set `STAFF_SECOND_FACTOR` to `required` on the Convex deployment. No release is needed.

## The owner's account

`staffAdmin.ensureOwner` puts the owner's live account on the team as Platform Admin, once per deployment, by a scheduled job that
runs when the code is deployed. After that it does nothing, so taking the account off or handing it over holds. Anyone else is
still added by hand with `staffAdmin.enroll`.

## Later: who sees what inside admin

**Engineering OS is for Platform Admins only** (the owner's decision, 2026-12-23): it is Divine Acquisition's own. Support
staff (`service_team`, "Vistrial support" to customers) help with user accounts. They keep the admin desk, and get
"Not found." for everything in Engineering OS, whatever else they were given. If delivery people join who should not run the
platform, they will need a role of their own.

## Code

| Piece | File |
|---|---|
| Pages | `src/app/(product)/admin/os/` |
| The frame: refused, choose, open, page | `src/components/engineering-os/frame/` |
| Its list of pages | `osNavigation` in `src/lib/shell/navigation.ts` |
| The app's link to it, team only | `EngineeringOsLink` in `src/components/engineering-os/entry.tsx` |
| The admin desk's row | `EngineeringOsCard` in `src/components/shell/staff-desk.tsx` |
| Backend | `engineeringOsDesk`, `openEngineeringOs` in `convex/staff.ts` |
