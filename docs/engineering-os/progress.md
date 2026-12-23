# Engineering OS: progress

Each phase adds a section. Earlier sections are not rewritten.

## Phase 01: foundation audit and capability preservation

**Status: complete.** Documentation and tests only. No app behaviour, schema, permission or deployment changed.

| | |
|---|---|
| Remote | `https://github.com/DivineAcquisition/Vistrial` |
| Branch at start | `claude/cool-volta-xv6ble`, clean, no local changes |
| Starting SHA | `80881af38cd842af25584592bdbaa5cbac0b3fe6`, the same as `main` |
| Working branch | `rebuild/engineering-os`, created locally from that SHA. **Not pushed** |
| Package manager | npm, from `package-lock.json` |
| Instructions followed | Root `AGENTS.md` (through `CLAUDE.md`). There are no nested ones |

`AGENTS.md` asks for the installed Next.js guide to be read before writing code. No Next.js code was written.

**Changed paths**, all new:

- `docs/engineering-os/inventory.md`
- `docs/engineering-os/plan.md`
- `docs/engineering-os/progress.md`
- `convex/engineeringOs.baseline.test.ts`

**Results.** The baseline before the change is in `plan.md`, section 3. After it:

| Command | Outcome |
|---|---|
| `npm test` (two halves in parallel) | Passed: 157 files, 1,256 tests. That is the baseline plus one file and 17 tests |
| `npm run lint` | Passed: 0 errors, the same 11 warnings |
| `npm run typecheck` | Passed |
| `npm run build` | Passed (3 of 6 runs in this phase; the others are the agent-only stop explained in `plan.md`, section 3) |
| `npm run assert:no-secrets` | Passed |
| `npm audit` | Not repeated; no dependency changed. It still fails as in the baseline |

**What was proven**

- Strategy output can be reached: chat → plan → run → channel-tagged offer analysis → Admin approval.
- Proposal review can be reached: call review → proposal → Admin approval → share → acceptance.
- A Member cannot read or change another client's call notes, reviews, proposals, briefs or objection runs
  through any function that takes their ids.

**What was not**

- A channel strategy does not exist (G7).
- Nothing ran against a real model, provider or deployment. Production was not inspected.

**Manual verification.** None in a browser: there is no development deployment or sign-in here, and no
screen changed.

**Rollback.** Revert the commit. No data was touched.

**Remaining gaps.** G1 to G12 in `inventory.md`, section 8. Fix first: G10 (a client's offer filed as the
organization's) and G1 (the lead sees the first wording, not the approved one). The dependency audit fails.

**Next.** Phase 02, only when asked.

## Phase 02: Selestial component audit and transfer plan

**Status: complete.** Documentation only. Nothing was copied from Selestial and no app file changed.

| | |
|---|---|
| Phase 01 evidence | Checked first: all four files are in the starting commit `f9d74ec`, clean worktree, `main` still `80881af`. Nothing had to be rebuilt |
| Selestial-AI | `b3c5adee65ed160194a1dc7a85a61a4726bf6cf3`, cloned outside this repository and made read-only. Its worktree is unchanged |
| Added | `reuse.md`, `interface-contracts.md`, `transfer-order.md`, this section |

**Proof**

| Check | Result |
|---|---|
| Every cited path, line and symbol against the pinned commits | 66 citations, 0 wrong |
| Contract examples against Vistrial's types | Compile; the two that must fail do |
| Which screens reach each candidate | Worked out from imports |
| Selestial's pure tests on Vistrial's versions, in a scratch copy | 124 pass. One screen suite could not load: the copy left out its fixture |
| The engine with a Meridian catalogue | Duplicate, missing deadline, denied and unanswered approval behave as asked. 0 messages, 0 network requests |
| Vistrial's Strategist and Briefing stories at 390 and 1440 | Rendered, no sideways scrolling |
| Lint, tests, build | Not run: documentation only |

**Blocked**

- **L1:** copying any Selestial file waits for the owner's written word on its licence. Phases 03 to 05 copy nothing.
- Selestial's screens were not run, so conclusions about their look are from source only.

**For Phase 03.** Build batch A in `transfer-order.md`. Checks it, or the phase named, must prove:

- [ ] Flag off: the Phase 01 baseline tests pass unchanged (03)
- [ ] Two clients: neither sees the other's synthetic records (03)
- [ ] One archived role shares a skill with an active role, and only the archived one stops (04, 05)
- [ ] A simulation sends nothing, and every case reaches the step it is about (12)
- [ ] A dashboard source goes down: the figure says so and never shows zero (23)
