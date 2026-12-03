# Building Albedian with Kiro

*Kiroween 2026 · Frankenstein · October 31 to December 2, 2026*

Albedian combines night photography, observational astronomy, spatial exploration and voice interaction. I wanted to bring out the detail in a night recording without introducing stars that the camera never captured, and let someone explore beyond that recording without confusing a simulation with an observation.

That made this an interesting project to build with Kiro. I could use specs to describe scientific behavior before building it, steering to keep that behavior consistent across the application, hooks to check changes as they happened, and custom agents to challenge the implementation independently of the agent writing it.

The most interesting experiment was the last one. I created a Kiro agent that could reject another agent's work. It ended up rejecting Kiro's own lead agent, too.

## Kiro at a glance

| Capability | How I used it | Result |
|---|---|---|
| Specs | Specify the behavior of a scientific instrument, including what it must do when it cannot identify an object. | 12 specs, 111 completed tasks, 7 open tasks |
| Steering | Separate scientific rules that apply everywhere from instructions specific to contracts, interaction design and testing. | 5 steering files, with 2 always included and 3 loaded by file match |
| Agent hooks | Trigger different verification workflows according to which part of the instrument changes. | 5 hooks, 31 recorded runs to 2 December |
| Custom agents | Give an independent auditor a different role from the agent implementing a change. | Commit-specific PASS or FAIL verdicts backed by reproducible evidence |
| Sub-agents | Gather context before writing specs and delegate independent fixes in isolated worktrees. | Parallel implementation and review across domain boundaries |
| Correctness properties | Express scientific and interaction rules as properties rather than relying only on example outputs. | 7 requirements and 9 properties in the predicted-sky spec; a repository-wide suite of 210 files using property-based testing |
| Kiro IDE | Coordinate specification, implementation, hooks and independent verification in the same development session. | 7 units landed during the November 10 and 11 lead session |

## 1. Specs: describing a sky the camera could not identify

[All specs](../.kiro/specs/) · Kiro Specs

One of the most important specs began with a failure case. What should Albedian do when a photograph is too dark to identify the stars in it?

The obvious solution is to display the stars expected to be there. But that introduces a scientific problem: a user might believe those stars were recovered from the photograph when they were actually calculated from a catalog.

I used Kiro to work through that distinction as a spec, rather than asking an agent to add a star overlay. Its context-gathering agents investigated three existing parts of the application: how an upload enters the processing pipeline, how the horizon solver establishes viewing geometry, and how the web application displays findings. The resulting [predicted-sky spec](../.kiro/specs/predicted-sky-for-every-upload/) contains seven requirements and nine correctness properties.

### Requirements, design and tasks each have a different job

| Kiro artifact | What it establishes in Albedian |
|---|---|
| `requirements.md` | The user-facing behavior, acceptance criteria and boundaries of the scientific claim. Requirements are written in SHALL form. |
| `design.md` | How that behavior maps onto the existing system, including correctness properties that can be checked independently of the interface. |
| `tasks.md` | The implementation work needed to reach the specified behavior. A task is checked off in the commit that completes its unit of work. |

For the predicted-sky feature, a successful catalog match is not interchangeable with a prediction. A match requires independent calibration with at least six held-out inliers and a median residual no greater than 3.0 pixels. When that evidence is missing, the application must retain the appropriate unresolved, ambiguous or predicted-only status. Missing verified capture information must remain missing.

This is the kind of distinction I wanted to settle at the requirements level. If it were left until implementation, an agent could create an impressive visual result that tells the user the wrong thing.

### Spec-driven development across the instrument

| Spec | Why I needed a spec rather than a single implementation prompt |
|---|---|
| [Predicted sky for every upload](../.kiro/specs/predicted-sky-for-every-upload/) | A prediction must stay distinguishable from a measured observation, even when both refer to the same astronomical object. |
| [Restoration for every upload](../.kiro/specs/restoration-for-every-upload/) | Making a recording easier to see must not introduce new points of light or change the original asset. |
| [Upload jobs](../.kiro/specs/upload-jobs/) | Processing progress must come from actual work, not a plausible animation that implies computation is happening. |
| [iOS capture companion](../.kiro/specs/ios-capture-companion/) | Define the capture companion's role in recording pointing information alongside the user's media. Kiro authored the requirements during the November 10 and 11 session. |

I kept the specs in the repository as part of the engineering process. The documentation gate fails if a spec is missing any of its three files. There are 111 commits that touch tasks.md, so the implementation record evolves with the spec rather than living in a separate checklist.

**What this gave me:** A way to review the scientific intent, architecture and actual implementation as separate things, while keeping them connected throughout the build.

## 2. Steering: give every agent the same scientific vocabulary

[Project steering](../.kiro/steering/) · Kiro Steering

I wanted an agent editing a button, an agent implementing an astronomy calculation and an agent working on the voice interface to understand the same rules about evidence. Those rules should not depend on which session happened to receive the original prompt.

The most important steering rule is simple: never invent photons. Albedian must distinguish what was measured, what was identified, what was calculated and what was modeled.

| Evidence class | Meaning |
|---|---|
| `observed` | Measured from the original camera pixels. |
| `catalog_matched` | Linked to an astronomical catalog after an independent calibration check. |
| `predicted` | Calculated from a catalog or ephemeris, rather than recovered from the recording. |
| `simulated` | Modeled by the application, with the distinction made clear to the user. |

These are application contracts, not just labels in the interface.

### Always-included steering and file-matched steering

I separated the five steering documents by the scope of the decisions they guide.

| Steering file | Inclusion | Responsibility |
|---|---|---|
| `product-vision` | Always | Keep the user's original observation at the center of the experience. |
| `scientific-integrity` | Always | Maintain the evidence model and prevent unsupported scientific claims. |
| `architecture-contracts` | File match: packages/** | Guide work on the contracts shared by different parts of the application. |
| `design-motion` | File match: apps/web/** | Guide the visual language, motion and interaction design. |
| `testing-pbt` | File match: `tests/**`, `**/__tests__/**`, `**/*.test.ts`, `**/test_*.py` | Guide property-based verification. |

The distinction between these inclusion modes matters. Scientific integrity is relevant everywhere; a particular rule about web motion is not. An agent working on astronomy needs the former, while an agent editing the web experience needs both. File-matched steering lets each task receive relevant domain guidance without putting every project instruction into every session.

Some of the resulting constraints cross several domains:

- Media restoration must trace back to an immutable, SHA-256-addressed source asset.
- Astronomy must keep calculated predictions separate from measured detections and decline an unsupported identification.
- Shared TypeScript and Python contracts must agree on how the same information is represented.
- Voice models translate speech into validated actions; deterministic code handles scientific and media computation.
- Spatial navigation must preserve the user's exact observation checkpoint, including the frame, time, crop, selection and audio state.

Steering communicates these rules to the agent. Contracts, tests and independent review enforce them in the software. That separation matters: an instruction to never fabricate a result is not itself a guarantee that an implementation will obey it.

**What this gave me:** A shared set of scientific and product rules across different agents, sessions and areas of the codebase, with domain-specific guidance loaded where it is useful.

## 3. Agent hooks: make the checks follow the change

[Project hooks](../.kiro/hooks/) · Kiro Hooks

I did not want every agent to depend on remembering which tests to run after making a change. I also did not want every small edit to require the entire release suite. The five Kiro hooks divide verification by the kind of change being made.

| Trigger | Check | Why this matters in Albedian |
|---|---|---|
| Contract or evidence file edit | Contract and evidence tests | A seemingly small schema change can change what a finding is allowed to claim across the application. |
| Camera or navigation file edit | Camera and navigation property tests | Changes to geometry or navigation must preserve the connection between the recording and the spatial experience. |
| Science file edit | Python science fixtures via pytest | Changes to astronomical calculations can produce plausible-looking but incorrect results. |
| Documentation file edit | Documentation and spec-link checks | The requirements and task record need to remain navigable as the implementation evolves. |
| Manual release hook | Full test suites, contract, documentation and provenance checks | The assembled release needs a broader check than any individual edit. |

The first four are file-edit hooks. The fifth is explicitly invoked before release. Kiro's logs record 31 hook runs: October 31 (10), November 10 (3), November 11 (15), December 1 (2) and December 2 (1).

This gives the development process two different levels of feedback. Kiro's hooks bring relevant checks into the editing workflow; the repository's six CI gates check the integrated result. Those gates cover TypeScript type checking and tests, pytest, contract parity, documentation verification and build.

For example, changing a finding's evidence representation belongs in the contract and evidence workflow, while changing the way a user returns from a star flight belongs in the camera and navigation workflow. Both need verification, but they do not need the same immediate check.

**What this gave me:** Event-driven verification based on the part of the instrument being changed, with a separate comprehensive release check instead of relying on a generic reminder to run tests.

## 4. Custom agents: I gave Kiro an agent that could reject Kiro

[Albedian auditor](../.kiro/agents/albedian-auditor.md) · Kiro Custom Agents

This was my favorite part of using Kiro.

A coding agent can explain why its implementation is correct. Asking that same agent to review its work does not necessarily give me an independent check. I wanted to separate the responsibility for writing a change from the responsibility for accepting it.

Using Kiro's custom agent creator, I created albedian-auditor: an independent, read-only reviewer with a specific input, a defined verification procedure and a PASS or FAIL output. Its responsibility is not to repair the code or agree with the lead. It is to find a reproducible reason why a proposed change should not be accepted.

### The auditor reviews a patch, not an agent's explanation of it

| Review method | What the auditor checks |
|---|---|
| Patch identity | SHA-256 and patch-id identify the exact change under review. |
| Parent/candidate regression | A regression test must distinguish the original defect from the corrected behavior: fail on the parent, pass on the candidate. |
| Mutation testing | At least three mutations challenge risky lines to see whether the tests can detect an incorrect implementation. |
| Seeded properties | Property tests are exercised under 20 seeds rather than trusting one generated run. |
| Scientific evidence | Observed, matched, predicted and simulated findings must retain their meaning. |
| Fabrication | Unsupported results and false computation must not pass review. |
| Privacy | The patch must respect the project's privacy constraints. |
| Contract parity | Independent fault samples challenge agreement between TypeScript and Python. |
| Security | The review examines risks including path traversal and oversized input. |
| Repository conventions | The change is also checked against commit and style conventions. |

The auditor cannot turn a failed check into a passing result by editing the implementation. A FAIL requires a defect it can reproduce. Fixes belong to an implementation lane, and the changed patch can then be reviewed again.

### What Kiro actually found

During November 10, the auditor issued 21 verdicts across seven units. Fourteen were failures. The findings were not just formatting issues.

| Reproduced defect | Consequence if it went unnoticed |
|---|---|
| A calibrated solution named stars 62 to 80 degrees outside the field of view. | The user could be presented with a convincing identification of the wrong sky. |
| A catalog-backed predicted finding included a pixel detection. | Calculated information could be mistaken for evidence recovered from the camera. |
| Noise-floor handling was wrong for stacked and color images. | Restoration could use an incorrect estimate of noise. |
| Python and JavaScript disagreed on whitespace in 448 of 88,320 phrases. | Separate parts of the voice system could interpret the same input differently. |
| A mutation at a 1.5x guard survived the tests. | The existing tests could pass even after a meaningful condition was deliberately changed. |
| Leaving the comparison wipe restored the wrong moment. | A user could lose the exact observation they had been inspecting. |
| A star note played with Music set to Off. | The application could ignore an explicit user preference. |
| A notched-phone layout ignored the right safe-area inset. | An apparently correct interface could place content in the wrong area on a different screen. |

### The moment that surprised me

The lead agent attempted to fix experience unit 9m v2. The auditor rejected the lead's fix. On two other occasions, it refused to begin reviewing because the commit hash it had been given did not exist.

I had intended to use Kiro to make an independent reviewer. Seeing that reviewer disagree with Kiro's own lead was a particularly useful demonstration that the roles were actually different. The auditor was checking the proposed change, not simply following the lead's conclusion.

### A verification protocol that other agents could use

On December 2 the verdict directory held 1,058 files. 840 of them have a line naming the verdict as PASS or FAIL (591 PASS, 249 FAIL), counted with `grep -E "VERDICT.*(PASS|FAIL)"` on the first such line of each file. These are verdicts across tools, not unique defects or Kiro-only reviews. Later Claude Code audit lanes followed the Kiro auditor's protocol; 63 verdicts explicitly name its agent file and the later briefs retain the same ten checks.

**What this gave me:** A reusable, adversarial review role established in Kiro, independent of the agent implementing the feature. Instead of asking for a second opinion, I could require a check against a particular patch and a reproduced reason for rejection.

## 5. Sub-agents: investigate together, implement separately

[Workstream organization](../.kiro/agents/organization.json) · Kiro Sub-agents

I used two kinds of delegation in Kiro for different problems.

The first was context gathering. Before writing the predicted-sky spec, Kiro's context-gatherer agents examined the upload path, horizon solver and web display. These are three distinct pieces of the same feature. Studying them separately helped establish where the new behavior belonged before defining the implementation.

The second was task execution. General task agents worked in parallel in separate Git worktrees, receiving a common brief and the auditor's failing verdict. A worktree isolates a proposed fix from other changes and provides a specific patch for the auditor to inspect. It also makes it possible to review the result without relying on the implementation agent's conversation history.

The project organization file defines seven workstreams: architecture, science, media, spatial, experience, voice and verification. Each has owned directories and relevant steering. That is the division of engineering responsibilities; the Kiro sessions used task agents to work in separate lanes where needed.

The workflow connects Kiro's native delegation with Git's isolation:

```mermaid
flowchart TD
    A[Lead identifies a task] --> B[Context-gathering agents inspect relevant domains]
    B --> C[Requirements and design]
    C --> D[Task agents in separate Git worktrees]
    D --> E[Independent auditor reviews exact patch]
    E --> F{Reproduced defect?}
    F -->|Yes| G[Return failing verdict to fix lane]
    G --> D
    F -->|No, checks pass| H[Eligible for integration and CI]
```

During the November 10 and 11 Kiro lead session, seven units landed. The same session produced the predicted-sky spec and the iOS companion requirements.

**What this gave me:** A way to use context isolation for research, worktree isolation for implementation and a separate custom agent for acceptance. Parallelism was useful because the agents had distinct jobs and reviewable outputs, not simply because more agents were running.

## 6. Correctness properties: test what should always hold

[Predicted-sky spec](../.kiro/specs/predicted-sky-for-every-upload/) · Kiro Correctness

A night photograph can contain any combination of stars, sensor noise, missing metadata and poor viewing conditions. Testing one photograph with a known answer is useful, but it cannot establish that the application respects its scientific rules on different inputs.

Kiro's spec workflow lets requirements be expressed as correctness properties. The predicted-sky spec contains REQ-SKY-1 through REQ-SKY-7 and the nine derived properties P-SKY-1 through P-SKY-9. The broader repository uses fast-check in 96 TypeScript files and Hypothesis in 114 Python files.

The following are examples of the actual application invariants that make this approach valuable, expressed here in plain language rather than quoted as exact spec text.

| Invariant | The kind of boundary it describes |
|---|---|
| Catalog identification requires independent calibration. | Fewer than six held-out inliers or a median residual greater than 3.0 px cannot satisfy the acceptance rule. |
| Evidence classes retain their meaning. | A predicted astronomical object cannot become an observed pixel detection just because a catalog contains it. |
| The source remains immutable. | Processing produces derived media; it does not rewrite the original recording. |
| Exploration is reversible. | Returning from the modeled sky restores the saved observation checkpoint, not an approximation. |
| Shared contracts agree. | The same input must not acquire incompatible meanings in TypeScript and Python. |
| Physical quantities have valid interpretations. | A nonpositive Gaia parallax must not be converted into a distance with the simple inverse-parallax formula. |

### Testing the tests

The custom auditor extends the property-based approach with two independent challenges: running properties under 20 seeds and deliberately mutating risky lines. The first explores different generated inputs. The second checks whether the tests can detect a deliberately introduced error.

The surviving 1.5x guard mutant is a concrete example of why this matters. The tests did not reject an incorrect condition, even though that condition was significant enough for the auditor to challenge. The cross-language whitespace discrepancy is another example of a defect that can hide behind successful individual inputs.

Together, the specs provide a place to define the expected behavior, the property tests explore that behavior over inputs, and the auditor challenges whether those tests are sufficiently discriminating. They are complementary checks, not a formal proof that every possible input works.

**What this gave me:** A way to move beyond example-driven testing toward explicit scientific and interaction invariants, and an independent mechanism for finding weaknesses in the tests themselves.

## 7. Kiro IDE: bring the capabilities together

The clearest example of these workflows operating together was the Kiro IDE lead session from November 10 at 07:40 through November 11 at 07:58, as recorded in the project logs. That window holds 4,159 model requests and 2,884 commands. The table below gives the two whole days.

| Whole day | November 10 | November 11 |
|---|---|---|
| Model requests | 2,435 | 1,734 |
| Commands | 1,667 | 1,224 |
| Hook executions | 3 | 15 |

Across that interval, Kiro coordinated implementation and audit work, landed seven units, wrote the predicted-sky spec and authored the iOS companion requirements. The independent auditor's 21 verdicts on November 10 show how much of that work involved challenging the implementation, not just generating it.

### Kiro's logs, day by day

These counts come from Kiro's agent logs on the build machine (`~/Library/Application Support/Kiro/logs/`). They are counted by event and never read for the content of a chat. A model request is a `model.invoke.start` event, a message is an `fs.appendMessages.ok` event, and a command is a `[Terminal] Executing command` event. Each event name is matched at the start of the log message, so a command whose text contains an event name is not counted. [`scripts/kiro-log-counts.sh`](../scripts/kiro-log-counts.sh) produces the table.

| Day | Model requests | Messages | Terminal commands | Other record |
|---|---|---|---|---|
| 31 Oct | 107 | 601 | 58 | 52 hook considerations, 10 hook runs |
| 1 Nov | 2 | 11 | 1 | |
| 2 Nov | 7 | 37 | 7 | |
| 3 to 5 Nov | 0 | 0 | 0 | Window open, model list refreshes only |
| 10 Nov | 2,435 | 1,072 | 1,667 | Kiro led from 07:40, 3 hook runs |
| 11 Nov | 1,734 | 250 | 1,224 | Kiro led to 07:58, 15 hook runs |
| 18 and 19 Nov | 0 | 0 | 0 | Window open and idle, hooks and agent profiles loaded |
| 1 Dec | 76 | 479 | 76 | 2 hook runs |
| 2 Dec | 1,107 | 1,534 | 1,080 | 1 hook run; overnight orchestration session |
| 3 Dec | 383 | 512 | 374 | 0 hook runs; counted at 07:27 EST at the time of writing, session still running |

On 10 and 11 November most messages were written by sub-agents and are kept in a different log file (`appendSubExecutionMessages`, 5,388 and 4,094 events). The table counts only the lead's `fs.appendMessages` events.
On 2 December a Kiro orchestration session ran science lanes and the custom auditor. The auditor failed the combined detector and ranking unit once (verdict `sci-combined`: a stale restore revision and surviving mutants) before passing it (verdict `sci-combined-v2`). The auditor also passed the search unit (verdict `sci-search`). On 3 December the session ran further science lanes and the auditor passed revision 47 (verdict `sci-47`), noting one surviving mutant as a test gap.

Days with no row have no Kiro log on this machine. I used Kiro on the build on other days as well, but no log kept here records a request on 3 to 9 November (other than the idle window), 12 to 17 November or 20 to 30 November. Those days may have run on another Kiro window, account or machine. If those logs turn up, they belong in this table.

### Check the repository numbers yourself

These figures can be reproduced from the repository, with no access to my machine.

```sh
ls .kiro/specs | wc -l                                          # 12 specs
cat .kiro/specs/*/tasks.md | grep -c '^\s*- \[x\]'             # 111 completed tasks
cat .kiro/specs/*/tasks.md | grep -c '^\s*- \[ \]'             # 7 open tasks
git log --oneline -- '.kiro/specs/*/tasks.md' | wc -l           # 111 commits touching tasks.md
git rev-list --count HEAD                                       # about 1,540 commits across tools
pnpm verify:docs                                                # specs, steering and links gate
```

The auditor verdict counts, the hook run counts and the day-by-day table come from local files (`.lead/` and Kiro's logs) that are not in the repository.

## 8. What all of this means when you use Albedian

The result should be simple for someone opening their first night photograph. They can inspect the light the camera recorded, see what can be reliably identified, explore the sky beyond their recording, ask questions and return to the exact original moment. They do not need to know anything about the agents or the tests behind it.

The limits are part of that experience. On December 3, 26 of 60 public test photos calibrated at solve chain revision 47; the independent check judged 17 of them correct and 4 imprecise, could not check the other 5, and found none wrong. Restoration can miss faint stars or hot pixels present in the original. The iOS companion has been tested on a Mac and in the simulator, not on a physical iPhone. When calibration cannot be independently established, the software should say so.

That was the reason for choosing this particular combination of Kiro capabilities: I wanted an application that could explore more than the camera could see, without claiming the camera saw more than it did.

## Explore the Kiro integration

| Start here | What to look for |
|---|---|
| [Predicted-sky spec](../.kiro/specs/predicted-sky-for-every-upload/) | How seven requirements lead to nine correctness properties. |
| [Steering](../.kiro/steering/) | Always-included scientific rules and file-matched domain guidance. |
| [Hooks](../.kiro/hooks/) | Domain-specific edit checks and the manual release workflow. |
| [Custom auditor](../.kiro/agents/albedian-auditor.md) | Patch identity, regression checks, mutations, seeds and verdict criteria. |
| [Agent organization](../.kiro/agents/organization.json) | How responsibilities are separated across the codebase. |
| [All specs](../.kiro/specs/) | Requirements, designs and implementation task history. |
| [Judge guide](judges.md) | The product demonstration and review path. |
| [README](../README.md) | The architecture and application. |
