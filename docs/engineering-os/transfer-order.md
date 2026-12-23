# Engineering OS: transfer order

Numbers in brackets are rows in `reuse.md`. Nothing here is built.

## 1. The first five

| Order | Piece | Why it is first | Blocked by |
|---|---|---|---|
| 1 | Decision card wording (4) | Every phase that follows asks someone to approve something | New fields (contract 3) |
| 2 | Steps taken (6) | 41 lines; needed wherever a role shows its work | L1 |
| 3 | Hold to approve (5) | Small and self-contained | L1 |
| 4 | Measured or not (3) | Every later figure depends on saying "not known" honestly | Nothing |
| 5 | Simulation engine (1, 2) | The only candidate that would take real time to write again. Proven to run here | Nothing until 12 |

## 2. Batches

| Batch | Phase | Contents | Can ship alone? | Must wait for | Undo |
|---|---|---|---|---|---|
| A. Boundary | 03 | Flag, access check, synthetic fixture. **No transfer** | Yes | — | Flag off |
| B. Registry | 04 | Roles over existing skills. **No transfer**; contracts 1 and 2 | Yes | A | Stop reading it |
| C. Lifecycle | 05 | Archive and restore a role. **No transfer** | Yes | B | Restore |
| D. Shell | 06 | 4, 5, 6, sidebar collapse (8), phone drawer (9) | Each piece alone | A, B; L1 for 5 and 6 | Flag off: today's shell returns |
| E. Drafts | 08 | Autosave (7) | Yes | Engagement record; L1 | Forms save on submit |
| F. Simulation | 12 | 1, 2, playback (12), test-before-publish (11) | Engine first, then screens | 11 for a design to simulate | Hide it. Nothing live depends on it |
| G. Reporting | 23 | 3, then trend chart (15), then figures (16) | One figure at a time | 13, 14, 15 for money | Remove the figure |
| H. Studio | Later | Canvas (13) | No | F in use, and a decision on two packages | — |
| — | Not scheduled | Conversations (14) | — | A decision to store client conversations | — |

**Before D, fix two Phase 01 findings:** G10 (a client's offer filed as the organization's) and G1 (the lead sees
the first wording). A better decision card in front of G1 would make a wrong approval look more trustworthy.

## 3. Strategist, sketched

Only data that exists is shown. "Channel" comes from the approved offer analysis; there is no channel plan yet,
and the sketch says so instead of inventing one.

**390 px**

```text
┌────────────────────────────────────┐
│ ☰  Northpeak ▾          Approvals 2│
├────────────────────────────────────┤
│ Strategist                     On  │
│ Client: Meridian Advisory (test) ▾ │
├────────────────────────────────────┤
│ NEXT DECISION                      │
│ Approve offer analysis, version 2  │
│ Approving authorizes: using it in  │
│ later work. Nothing is published.  │
│ If you wait: it stays a draft.     │
│ [ Review ]                         │
├────────────────────────────────────┤
│ ACTIVE STRATEGY                    │
│ Lead with a guaranteed audit       │
│ Draft · waiting for approval       │
├────────────────────────────────────┤
│ CHANNEL                            │
│ Paid social · measure: cost/lead   │
│ No channel plan yet.               │
├────────────────────────────────────┤
│ EVIDENCE (3)                       │
│ Observed   Alder: free audit    ›  │
│ Your data  Not connected        ›  │
│ Inferred   No guarantee stated  ›  │
├────────────────────────────────────┤
│ Home    Tasks    Briefing    More  │
└────────────────────────────────────┘
```

**1440 px**

```text
┌──────────────┬──────────────────────────────────────────────┬─────────────────────────┐
│ Northpeak  ▾ │ Strategist  On          Client: Meridian ▾   │ NEXT DECISION           │
│ Meridian   ▾ ├──────────────────────────────────────────────┤ Approve offer analysis, │
│              │ Overview  Research  Offers  Diagnostics  ... │ version 2               │
│ Attract      ├──────────────────────────────────────────────┤                         │
│ ▸ Strategist │ ACTIVE STRATEGY                              │ Approving authorizes    │
│ Convert      │ Lead with a guaranteed audit                 │ Using it in later work. │
│ ▸ Dealmaker  │ Draft · version 2 · waiting for approval     │ Nothing is published.   │
│              ├──────────────────────┬───────────────────────┤                         │
│ Library      │ CHANNEL              │ MEASURE               │ If you wait             │
│ Chats        │ Paid social          │ Cost per lead         │ It stays a draft.       │
│ Clients      │ No channel plan yet  │ Not connected         │                         │
│ Connections  ├──────────────────────┴───────────────────────┤ [ Review ]  [ Decline ] │
│              │ EVIDENCE                                     ├─────────────────────────┤
│              │ Observed   Alder: free audit         Nov 13  │ STEPS TAKEN             │
│              │ Observed   Birch: fixed-fee review   Nov 13  │ • Read approved research│
│ ‹ Collapse   │ Inferred   No guarantee is stated            │ • Checks passed         │
└──────────────┴──────────────────────────────────────────────┴─────────────────────────┘
```

Order on a phone: the decision, then what it is about. Every state is words, never colour alone. Members see
"An Owner or Admin decides" in place of the buttons.
