# Engineering OS: where it lives

**On the team's address, admin.vistrial.io, under `/admin/os`.** Decided by the owner on 2026-12-23. It was inside the
customer app before (`/app/engineering-os`); those addresses are gone, and never opened in production.

| Address | For | What is there |
|---|---|---|
| app.vistrial.io | Customers and the team | The product |
| admin.vistrial.io `/admin` | The Vistrial team | Opening a customer's organization, form submissions, the platform stop. User management can go beside these |
| admin.vistrial.io `/admin/os` | The Vistrial team | Engineering OS: the example engagement, Agents & Skills |

## Getting in

1. Sign in. `src/proxy.ts` already asks for that on everything under `/admin`.
2. On the team, with a second factor on this session: `staffQuery`, as for the rest of the admin desk.
3. `staff.engineeringOsDesk` lists the workspaces the person could work in. Only synthetic ones, and only where the rules
   in `isolation.md` hold for everything except an open grant.
4. If the workspace is not open yet, the page asks for a reason and a length of time. `staff.openEngineeringOs` makes the
   same logged grant the admin desk makes, for these workspaces and no others. It closes by itself.

Every page's own queries check all of it again. Anyone refused reads "Not found." and how to use another account.

**Off, which is every production server today:** each page is a missing page, the app has no link to it, and the admin
desk tells the team that it is switched off there.

## Later: who sees what inside admin

Support staff (`service_team`, "Vistrial support" to customers) and Platform Admins both open `/admin`. In Engineering OS,
support staff can read an example they have been added to and opened. Before real client work goes in, or support staff are
hired, decide whether support should see it at all, and whether delivery people need a role of their own. Nothing here
decides that.

## Code

| Piece | File |
|---|---|
| Pages | `src/app/(product)/admin/os/` |
| The frame: refused, choose, open, page | `src/components/engineering-os/frame/` |
| Its list of pages | `osNavigation` in `src/lib/shell/navigation.ts` |
| The app's link to it, team only | `EngineeringOsLink` in `src/components/engineering-os/entry.tsx` |
| The admin desk's row | `EngineeringOsCard` in `src/components/shell/staff-desk.tsx` |
| Backend | `engineeringOsDesk`, `openEngineeringOs` in `convex/staff.ts` |
