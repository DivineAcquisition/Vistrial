# The team's development site

Engineering OS at a private web address, on the shared development deployment, with invented data. It is the preview of one
branch, `rebuild/engineering-os`. Vercel asks for a team login before it shows anything, and then the site asks for its own.

## How it is put together

| Part | State |
|---|---|
| Convex `calm-spider-678` | Has this code, `ENGINEERING_OS` = `development`, and `ENGINEERING_OS_DEPLOYMENT` = its own address |
| Clerk, development side | Accepted by that deployment. Two-step sign-in is on. Choosing an organization first is off, because the app's own sign-in cannot do that step |
| Vercel, preview settings **for that branch only** | A person adds the four lines below. Not production, and not every preview |

```text
ENGINEERING_OS=development
ENGINEERING_OS_DEPLOYMENT=https://calm-spider-678.convex.cloud
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=<the development publishable key, pk_test_>
CLERK_SECRET_KEY=<the development secret key, sk_test_, from Clerk to Vercel and nowhere else>
```

With those, `scripts/vercel-build.sh` builds the site against that deployment and **pushes nothing to it**. The functions there
are updated apart, with `npx convex dev --once` and the development key. Without them the branch gets an ordinary preview.

Production cannot take this path: the script wants `VERCEL_ENV=preview`, the web server refuses a production deployment, and the
backend refuses any deployment but that one. A preview address has sign-in only with a `pk_test_` key (`isClerkHost`).

## Then, once for each person

1. Sign up on the site, and turn on two-step sign-in under Account
2. `npx convex run staffAdmin:enroll '{"userId":"<id>","role":"platform_admin"}'`
3. Seed the examples with that id as `operator` (`isolation.md`, section 4)
4. Sign out and in once, so the session says there is a second step. Open `/admin`

## Undoing it

Remove `ENGINEERING_OS` from Convex and the four lines from Vercel. Reset the examples first.
