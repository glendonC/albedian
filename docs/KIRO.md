# Albedian and Kiro

Albedian's first version was committed from Kiro's agent on 31 October, in a session of 601 messages and 107 model
requests; a ledger of that day credits the first drafts of the steering, five of the specs and four of the hooks to
another agent writing in Kiro's format, and a Kiro session with tightening them. The twelve specs in `.kiro/`, eight
of them from the first version, hold the build's tasks; its steering and hooks are the project's rules; Kiro's custom
auditor agent set the checks the later audits followed; and from 10 November 07:40 to 11 November 07:58 Kiro led the
whole build. Kiro's own logs show it at work on six days: 31 October, 1 November (11 messages), 2 November, 10 and 11
November, and 1 December. The owner says Kiro was used every day of the build; the logs kept on this machine show
requests on those six days only, so this page counts those and records the rest as the owner's statement (below). This page says what Kiro did, from which record, and what other tools did, so neither is presented
as the other.

Records this page cites: git (every commit named here is on `main`); `.kiro/`, tracked whole (`.gitignore` names no
path there, as the Kiroween rules ask, so a settings file Kiro writes there must hold no key, token or password when
it is committed); Kiro's own agent logs on the build machine
(`~/Library/Application Support/Kiro/logs/<window>/window1/exthost/kiro.kiroAgent/`), counted by event and day and
never read for a chat's words; and the lead's local work files under `.lead/`. The agent logs and `.lead/` are not in
the repository (git ignores `.lead/`), so they are named here in code spans.

## Where to look
| Kiro surface | Open | What it shows |
|---|---|---|
| Specs | `.kiro/specs/predicted-sky-for-every-upload/` | Requirements in SHALL form with properties P-SKY-1 to 9 derived from them, a design, and tasks that each unit ticks in its own commit |
| Steering | `.kiro/steering/scientific-integrity.md` | The four evidence classes and the rule that nothing predicted or simulated is called observed, loaded into every request |
| Hooks | `.kiro/hooks/` | Tests, property tests and link checks that run on the edit of the files they guard |
| Custom agent | `.kiro/agents/albedian-auditor.md` | An auditor with no stake in the change: patch identity, tests first, mutants, 20 property seeds, evidence labels, fabrication, privacy, TS and Python parity, security |
| Sub-agents | the fixes and builder units below | Parallel agents, one per worktree, each from a shared brief and a failing verdict |
- What was unusual: the auditor was adversarial on purpose and was never the author. It failed the Kiro lead's own fix
  of one unit (experience 9m v2), and it refused to start twice because the request named a commit that did not exist.
- What surprised us: the auditor found defects that the unit's own tests passed over, such as a surviving mutant at
  1.5 times, a note that played with Music set to Off, and whitespace that Python and JavaScript read differently in
  448 of 88,320 phrases. The table under "The custom agent" lists them.
- What is not claimed: Kiro did not write most of the code. The Claude Code lanes did, from 4 November and again after
  11 November; "The rest of the build" says so.
## Kiro's logs, day by day
Counted by event from the agent logs on the build machine (`~/Library/Application Support/Kiro/logs/` and
`~/.kiro/logs/`), never read for a chat's words. A model request is a `model.invoke.start` event; a message is an
`fs.appendMessages` event; a command is a `[Terminal] Executing command` event.
| Day | Model requests | Messages | Terminal commands | Other record |
|---|---|---|---|---|
| 31 Oct | 107 | 601 | 58 | 52 hook considerations |
| 1 Nov | 2 | 11 | 1 | |
| 2 Nov | 7 | 37 | 7 | |
| 3 to 5 Nov | 0 | 0 | 0 | the window stayed open (model list refreshes only) |
| 10 Nov | 2,435 | | 1,667 | Kiro led from 07:40 |
| 11 Nov | 1,734 | | 1,224 | Kiro led to 07:58 |
| 18 and 19 Nov | 0 | 0 | 0 | the window opened and ran idle (hooks and agent profiles loaded) |
| 1 Dec | 26 | 162 | 27 | the session that restamped this page, counted to the time of writing |
Days with no row have no Kiro log on this machine. The 10 and 11 November message counts are kept in a different log
file (`appendSubExecutionMessages`, 5,388 and 4,094 events) and are not set beside the others.
The owner's statement: Kiro was used on the build every day. This page does not turn that into counts, because no
log kept here records a request on 3 to 9 November (other than the idle window), 12 to 17 November or 20 to 30
November. Work on those days may have run on another Kiro window, account or machine whose logs are not here; if
those logs are found, they belong in this table.
## Kiro and the first version (31 October to 2 November)
- Kiro's agent log of the window opened at 12:13 on 31 October shows it working in this repository that afternoon:
  601 messages, 107 model requests, 58 terminal commands, the steering loaded as many times as it made requests, and
  10 hook runs (the camera property tests twice, the science fixtures once, the docs links seven times). Its terminal
  ran `git commit` 6 times between 14:00 and 15:00, once between 15:00 and 16:00 and 4 times between 17:00 and
  18:00; `main`'s 11 commits of that day fall 6, 1 and 4 in those same hours.
- Those commits are the first version: `d22a79097` (the monorepo: contracts, packages, services and the web app),
  `693196695` (`.kiro/`: eight specs with requirements, design and tasks; five steering files; five hooks;
  `.kiro/agents/organization.json`), then the tests, the docs and the first engines.
- A ledger written that day (`docs/internal/kiro-contributions.md`, a folder the same afternoon's commit `f1c9eaf1e`
  put outside git, so a judge cannot open it) credits the first drafts of the steering, five of the specs and four of
  the hooks to the Antigravity agent, writing in Kiro's schema, and records one Kiro IDE session that tightened two
  specs and two steering files, added properties and property tests, and added the fifth hook,
  `pre-release-audit.kiro.hook`. No record names the tool that wrote the code of `d22a79097`.
- On 1 November the same log shows 11 messages and 2 model requests between 22:00 and 23:00, and no commit.
- On 2 November the same log shows 37 messages and 7 model requests between 10:00 and 11:00, with 3 `git commit`:
  that morning's three commits (`4fc94ec51`, `2a1d0980a`, `cd6f7733b`, the spatial observatory).

## The specs: the record to the end
- `.kiro/specs/` holds 12 specs in Kiro's form: requirements in SHALL form, a design, and tasks linked back to the
  requirements. Eight came in the first version on 31 October. Kiro wrote `predicted-sky-for-every-upload` and the
  requirements of `ios-capture-companion` on 10 and 11 November (committed in `dcdbd65d`); the Claude Code sessions
  added that spec's design and tasks (`ff8f2630`, that evening) and the specs `upload-jobs` and
  `restoration-for-every-upload` the same day (`4a12e6f6`, `b59ae181`).
- A unit with a task ticks it in its own commit. On `main` at `387f7434f`, counting every box in the 12 `tasks.md`
  files, 115 tasks are ticked and 7 open, 6 of them in `ios-capture-companion`, and 111 commits touch a `tasks.md`,
  nearly all of them the Claude Code lanes' unit commits. `pnpm verify:docs`, one of CI's gates, fails if any spec lacks its requirements, design or tasks.
- The specs name their properties, and the tests carry them: on `main` at `387f7434f`, 96 TypeScript files use
  fast-check and 115 Python files use Hypothesis.

## Steering and hooks, still in force
- Five steering files: two always included (`product-vision.md`; `scientific-integrity.md`, the four evidence classes
  and the rule that nothing predicted or simulated is ever called observed) and three by file match
  (`architecture-contracts.md` for `packages/**`, `design-motion.md` for `apps/web/**`, `testing-pbt.md` for tests).
  Kiro's logs show the steering loaded 4,285 times, as many as its model requests.
- Five hooks in Kiro's `.kiro.hook` form: four on file edits (the contract and evidence tests; the camera and
  navigation property tests; the science fixtures; the docs and spec links) and one by hand before a release. In
  Kiro they ran 28 times: 10 on 31 October, 3 on 10 November and 15 on 11 November. The hook named "Verify Domain
  Contracts & Schema Parity" runs only the TypeScript contract and evidence tests on an edit to their `.ts` files, so
  the check of both languages against one shared fixture is run by hand.

## The custom agent: the independent auditor
- `.kiro/agents/albedian-auditor.md`, made with Kiro's custom agent creator (`db972af7`). It audits one lane commit
  with no stake in it: patch checksum and patch-id, tests first, mutants, property seeds, evidence labels,
  fabrication, trip privacy, dashes and conventions, contract parity and security, then writes a PASS or FAIL verdict.
- In Kiro it wrote 21 verdicts on 10 November on 7 pieces of work, 14 of them fails, several at once, each in its own
  detached audit worktree, and 7 more on 11 November before the hand-over (`.lead/kiro/verdicts/`); Kiro's logs
  show 2,213 and 1,694 custom agent tool choices those two days. Twice it refused to start because the lead's
  request named a commit hash that did not exist; the lead had typed the hash instead of copying it from git output.
- The later audits were made by Claude Code audit lanes from that file: the audit lane's brief of 13 November begins
  "`.kiro/agents/albedian-auditor.md`: your role, the ten checks, the shell rules and the verdict format. Follow it."
  (`.lead/briefs/AUDIT.md`), and every audit lane's brief points to `.lead/kiro/AUDIT_CHECKLIST.md`, headed "Kiro
  lead, from 2026-11-10", whose ten checks are the agent's ten. On 1 December the verdicts folder holds 1,040 files:
  28 written while Kiro led and 1,012 since; 63 of them name the agent's file. Of the 1,040, 721 carry a verdict line
  that starts `auditor VERDICT`: 487 PASS and 234 FAIL. A FAIL is a defect the auditor reproduced, so about one
  verdict in three sent a unit back.

| Unit | Verdicts | What the auditor caught |
|---|---|---|
| integrity 27 | PASS | Ran 34 of its own samples through TS and Python; 33 agree, and the one difference predates the unit |
| experience 9m | FAIL, FAIL, PASS | Leaving from the compare wipe restored the session start (v1); after the lead's first fix, a wipe opened over the sky or 3D space counted as the moment left (v2) |
| render 14b | FAIL, PASS | Two surviving mutants: the stay guard at 1.5 times and the one light year tolerance at 0.05 |
| hud 5b | FAIL, PASS | Sideways on a notched phone the star landed under the sheet: the layout ignored the right safe-area inset |
| language 6b | FAIL, FAIL, PASS | Python and JavaScript whitespace differ inside the new star name pattern (448 of 88,320 phrases); then four look-behind mutants |
| solver 10l | FAIL x4, PASS | The noise floor fell on stacked and colour images (real clip detections 129 to 1,214); a zero MAD fallback below the old one; injected test stars scaled to one noise and found against another (an SNR 18 star read 5,102 sigma) |
| audio 15 | FAIL x4, PASS | A star note played with Music set to Off; then while the music was unavailable; then a note in a silence was cut at full level; then the doc misstated the output route's level |

## The days Kiro led (10 November 07:40 to 11 November 07:58)

Kiro ran as the lead in the Kiro IDE on a Claude model, from the handoff prompt `.lead/prompts/kiro-lead.md`: 2,435
model requests and 1,667 commands on the 10th, 1,734 and 1,224 on the 11th. It finished the seven units the Claude
Code lanes had left committed but not landed, then wrote a new spec and built its first parts.

### Fixes
- Kiro general task agents, one per lane worktree and run in parallel, wrote the first fixes from the shared
  brief `.lead/kiro/FIX_BRIEF.md` and the failing verdict: render 14b v2, hud 5b v4, language 6b v2 and v3,
  solver 10l v2 and v3, audio 15 v2 and v3.
- The lead wrote experience 9m v2 and v3, solver 10l v4 and v5, and audio 15 v4 and v5, each tests first.
- A fresh auditor checked every fix, until all 7 passed; the lead never audited its own.

### Landed on main by Kiro, all pushed
| Commit | Unit | Written by | Kiro's part |
|---|---|---|---|
| `6549f476` | data 11 (226 Hipparcos stars) | data lane | landed (the Claude Code auditor lane had passed it) |
| `e64b0f67` | integrity 27 | integrity lane | audit, gates, landed |
| `b79ec740` | experience 9m | experience lane, then the Kiro lead | two fixes, audits, gates, landed |
| `075feab0` | hud 5b | hud lane, then a Kiro fix agent | audits, fix, gates, landed |
| `053b6eed` | render 14b | render lane, then a Kiro fix agent | audits, fix, gates, landed; rebased onto 9m by the lead |
| `51bcc3df` | language 6b | language lane, then Kiro fix agents | audits, two fixes, gates, landed |
| `000c4b3b` | solver 10l | solver lane, then Kiro fix agents and the lead | audits, four fixes, gates, landed |
| `2d49b447` | audio 15 | audio lane, then Kiro fix agents and the lead | audits, four fixes, gates, landed |
| `db972af7` | this write-up and the auditor agent | the Kiro lead | written, docs and contract checks, landed |
| `eeab4d15` | sky-2 (below) | a Kiro builder agent | audit, gates, landed |
| `cd10d044` | sky-1 (below) | a Kiro builder, then a Kiro fix agent | audits, fix, gates, landed |
| `dcdbd65d` | the predicted-sky and iOS companion specs, and this record | the Kiro lead | written, landed |

Every lane unit's landing ran all six gates on the lane commit through `.lead/locked_gates.zsh`, then the combined
commits on a scratch worktree (`.lead/kiro/land_batch.zsh`), and landed only when main's tree equalled the scratch
tree.

### Spec: `.kiro/specs/predicted-sky-for-every-upload/`
After the owner decided that every photo or clip must get a sky, visible stars or not, Kiro wrote a spec and built
its first parts with sub-agents, each unit in its own worktree, tests first, audited by a fresh `albedian-auditor`;
its agents wrote the first version of every unit below; Kiro landed two, three more were finished after
the hand-over, and one is still open.
- `requirements.md` (REQ-SKY-1 to 7, with properties P-SKY-1 to 9 derived from them), `design.md` and `tasks.md`,
  written by the Kiro lead from three Kiro `context-gatherer` analyses of the upload path, the horizon solver and the
  solution contract, and the web display.
- The three layers: the sky predicted for the file's time and place (`predicted`); the predicted sky lined up over
  the photo from an approximate pose with its uncertainty (`predicted`, solution `approximate`); exact
  `catalog_matched` only through the unchanged held-out verification.

| Unit | Written by | Audits in Kiro's session | State |
|---|---|---|---|
| sky-2, predicted sky for every upload with a recorded time and place | Kiro builder agent | PASS | landed `eeab4d15` |
| sky-1, the pose estimate contract (TS and Python) | Kiro builder, then a Kiro fix agent | FAIL, PASS | landed `cd10d044` |
| sky-3, the head-worn Moon pose | Kiro builder, amended three times on the lead's decisions, then Claude Code fix agents | not yet | landed `0a65da83` on 2026-11-11, after later audits (below) |
| sky-5, the web display of the layers | Kiro builder, then Kiro fix agents, then Claude Code fix agents | FAIL | landed `9b0778c7` on 2026-11-11, after later audits (below) |
| solver-10k, tile catalog in the triangle search | Kiro builder, then Kiro fix agents | FAIL, FAIL | split: the tile pass kept for 10k-b, still open (`docs/science/PHONE_PHOTO_BENCHMARK.md`) |
| solver-10k-a, the pinned search made fast | Kiro fix agent, then Claude Code fix agents | FAIL (non-finite input crash, a timing flake) | landed `f5da344c` on 2026-11-11, after later audits (below) |

- After Kiro's record of these units was written (`dcdbd65d`, 2026-11-11 07:56), a Claude Code lead took over from
  the Kiro lead's checkpoint (08:56). Three units were then audited again, and their last versions (sky-3's fifth,
  sky-5's fourth, solver-10k-a's third and fourth) were written by that lead's Claude Code fix agents; then they
  landed: sky-3 after a FAIL and a PASS on its fifth version, sky-5 after a FAIL and a PASS, solver-10k-a after two
  FAILs and a PASS. Those verdicts (`.lead/kiro/verdicts/`) name Claude Code sub-agents and audit lanes as their
  auditors, so this page does not count those audits or fixes as Kiro's. The spec's `tasks.md` records each landing.
- What Kiro's auditors caught: a calibrated tile-pass solution naming stars 62 to 80 deg outside the field, through
  radial terms that folded over (solver-10k); then wrong stars inside the field from fits pushed to the distortion
  bound (solver-10k v3); a catalog-backed predicted finding with a pixel detection that no test would have refused
  (sky-1); a clip gate keyed on a clock the stage never followed, and "too few stars" said of photos with many
  (sky-5); a NaN detection that crashed the fast search where main returned a solution (solver-10k-a).
- The real case, the owner's newest head-worn clip, counts only: before, `unresolved` with 146 pixel-only
  detections; with sky-2 on main, `predicted_only` with 65 predicted findings; with sky-3 (then on its branch, landed
  later that day as `0a65da83`), `approximate`, lined up from the Moon 3.30 s into the clip, within about 9 degrees
  near the Moon.

### Spec: `.kiro/specs/ios-capture-companion/`
- `requirements.md` (committed 2026-11-11 as a draft; the owner confirmed it as the scope later that day, task 0 of
  the spec's `tasks.md`): a native iOS app for aiming and capture that records where the phone pointed as a solver
  hint, never as evidence, with property tests derived from the requirements.

### Not done in these sessions
- Steering that carries the owner's rules (no trip data, no dashes, commit conventions), hooks for the checks
  run by hand (dash, trip, contract parity, a unit ready report), MCP for CI runs, and the Kiro CLI. None of the
  first three is in `.kiro/` on main at `387f7434f`: it holds the same five steering files and five hooks, by name,
  as on 2026-10-31 (the agent file was edited once since, on 24 November, to name its reading list by repository
  paths), and no MCP settings.

## The rest of the build
On 3 November the records show Kiro idle (its agent logs show no request from 3 November until 10 November) and do
not establish which tool made that day's 23 commits. From 4 to 9 November, and again from 11 November 08:56 to the
freeze, the code was written by Claude Code sessions, a lead and lanes, a unit with a task ticking it in these specs;
from 13 November the owner's Google Antigravity agent also worked on the repository at times (`.lead/STATE.md`, 13
and 18 November). The iOS companion was built from 13 November in `apps/ios` by a Claude Code lane and has been built
and tested only in the iOS Simulator and in tests on the Mac, never on an iPhone (`apps/ios/README.md`: "builds are
for the simulator only").
