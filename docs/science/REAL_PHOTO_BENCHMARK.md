# Real photo benchmark

Every photo of the real photo corpus ([REAL_PHOTO_CORPUS.md](REAL_PHOTO_CORPUS.md)) goes through the product's real upload path, and every solution the product claims is judged against an independent solver, astrometry.net. It is the kept, repeatable measurement that each later solver change is judged by. It changes no solver code.

Labels: [tested] by `tests/science/test_real_photo_benchmark.py`; [measured] in the kept run named beside it; [verified] read at the source named; [inference]; [proposed] a choice made here that a later unit may change; [open] not settled.

## Headline

**On the solve chain at revision 47 the product calibrates 26 of the 60 photos; the check judges 17 of them correct and 4 imprecise, cannot check the other 5, and finds none wrong or a false solve.** In run `rev47` (3 December; the commits are `767f0681b` and `cb36a1aca`, and every record names `cb36a1aca`, with no uncommitted changes) the check judges 21 claims, and 653 catalog_matched findings are confirmed, 14 are the right star placed badly, 2 name a wrong star and 17 name a star the check finds nowhere within tolerance: the same 14, 2 and 17 as in `search-b`, in the same four photos (`rp-a-12`, `rp-a-05`, `rp-b-15`, `rp-b-05`). One photo is new against `search-b` (`rp-a-04`, calibrated and correct, all 36 findings confirmed) and the confirmed findings rise by 49: 36 on `rp-a-04`, 2 on `rp-a-07`, 4 on `rp-b-01` and 7 on `rp-b-17` [measured, recounted from the run's `frames.jsonl` and `summary.md`]. The run's `summary.json` lists no wrong or false-solve claim, and no job timed out or errored. This unit has not been audited yet [open].
At revision 46 (run `search-b`, kept as history) the product calibrated 25 of the 60 photos; the check judged 16 of them correct and 4 imprecise, could not check the other 5, and found none wrong or a false solve. In run `search-b` (2 December; the commits are `f6fa54e33`, `aaf7a34ae` and `cad90ed96`, the tip of branch `kiro/sci-search`, which lands on main as that change; every record names `cad90ed96`, with no uncommitted changes) the check judges 20 claims, and 604 catalog_matched findings are confirmed, 14 are the right star placed badly, 2 name a wrong star and 17 name a star the check finds nowhere within tolerance: the same 14, 2 and 17 as in `combined2`, in the same four photos (`rp-a-12`, `rp-a-05`, `rp-b-15`, `rp-b-05`). Three photos are new against `combined2`: `rp-a-06` is correct, `rp-b-04` is imprecise (median offset 3.18 px) and `rp-b-07` is calibrated and unchecked, because the check did not solve it [measured, recounted from the run's `frames.jsonl` and `summary.md`]. The auditor passed the unit (verdict `sci-search`) and reran five photos to the same records [verified: AUDIT's verdict, items 6 and 7]. Three photos lose confirmed findings against `combined2` and the cause is not diagnosed [open].

On 2 December before that change (run `combined2`, main at `d693352b8`) the product calibrated 22 of the 60 photos; the check judged 15 of them correct and 3 imprecise, could not check the other 4, and found none wrong or a false solve. In that run (every record names that commit, with no uncommitted changes) the check judged 18 claims. Of their 586 catalog_matched findings it confirms 553, 14 are the right star placed badly, 2 name a wrong star and 17 name a star it finds nowhere within tolerance. All 19 wrong star and no star findings sit in four photos: `rp-a-12` (2 wrong star, 7 no star), `rp-a-05` (6 no star), `rp-b-15` (3 no star) and `rp-b-05` (1 no star) [measured]. `rp-a-05` and `rp-a-12` are the two photos where those findings are disputed, not settled: the check judges both imprecise, while crops of the pixels put a star under every disputed product position and blank sky under the check's. `rp-a-12` stays labelled disputed and not independently verified (see "Outcomes on main on 2 December") [measured; the reading is inference; a third solver is open]. Four photos calibrate but cannot be checked, because the check did not solve them: `rp-a-01`, `rp-a-02`, `rp-b-03` and `rp-b-20` [measured].

On 29 November (run `submission-count-principal-point-again`, main at `3d9b8f0fc`) the product had calibrated 18 of the 60 photos; the check judged 13 of them correct and 2 imprecise, could not check the other 3, and found none wrong or a false solve. In that run (every record names that commit, with no uncommitted changes) no claim is wrong or a false solve as a whole. Of the 497 catalog_matched findings in the 15 claims the check can judge, it confirms 479, 11 are the right star placed badly, none names a wrong star, and under 7 it finds no star within tolerance: 6 in `rp-b-15` and 1 in `rp-b-05`, two of the five photos blind-sweep-one newly calibrated. `rp-b-21` is new since the run before: principal-point-second-fit-one (solve revision 37) calibrates it, and the check confirms all 29 of its matched stars [measured]. `rp-b-08` and `rp-b-15` are imprecise: their median offsets from the check are 3.05 px and 3.61 px, over the 3 px line. `rp-b-03`, `rp-b-07` and `rp-b-20` calibrate, but the check did not solve them, so their claims are unchecked [measured]. AUDIT's own measure in its verdict on blind-sweep-one (28 November, second read) finds the check's fit off in the band of `rp-b-15` that holds its six, where under the product's fit each sits on its V 3.2 to 4.3 star, and judges the name in `rp-b-05` the right star by brightness, its position there perhaps a few pixels off [verified: AUDIT's verdict; not measured again here]. In the run before (`submission-count-blind-sweep`, 28 November, on `4e5beba316`) 17 calibrated: 12 correct, 2 imprecise and 3 unchecked; the check confirmed 450 of 468, 11 were placed badly, none named a wrong star and under 7 it found no star [measured]. Solve revisions 39 (names-english-one, deep-sky titles only) and 40 (detect-once-2, a still detected once) landed after this run; AUDIT's own run of the sixty on detect-once-2 gave every status the same and moved no catalog_matched name [verified: AUDIT's verdict, 29 November]; the check's offsets were not measured again.

On 11 November (run `realsky2-main`, main at commit `e65dc9ca`, the commit every record of that run names), photo `rp-b-06` was the only photo of 60 that the product calibrated. Of its 17 catalog_matched findings, the check confirmed 14. Finding `hip-84345` named a wrong star: the named star lay 9.31 px from the detection, while another catalog star lay 2.86 px from it. Finding `hip-86032` named a star that is not there: the named star lay 17.82 px from the detection and no catalog star lay within its 6.52 px tolerance. Finding `gaia-dr3-1201067439457715072` was the right star placed badly, 7.25 px against a 6.43 px tolerance [measured].

## What is measured, and how

**The product path.** For each photo, `research/benchmarks/real_photos/measure.py` posts the file's bytes to `POST /api/ingest` on a TestClient of `services.api.app`, with a temporary upload store inside the run's folder (never `data/`), then calls `POST /api/ingest/{sha256}/solve` and reads `GET /api/ingest/{sha256}/solution`: the same calls an upload in the app makes. The record keeps:

- what the stored asset carries, as booleans and labels only: a recorded capture time, a UTC offset, a place, the camera make and model and which camera fields are present, and where each came from. Never a time, an offset or a coordinate [tested];
- the job's state and stages with their real denominators, and the seconds for the upload and for the solve;
- the solution's status, the solver that produced it, its findings per evidence class, its quality numbers and its warnings (a warning that holds a capture value would be replaced by a note; none did);
- for each `catalog_matched` finding, its measured pixel, its FWHM and the catalog star it names, so the claim can be judged later without running the job again.

**The independent check.** `research/benchmarks/real_photos/oracle.py` runs astrometry.net 0.97's `solve-field` on the photo file, reads the solution back with astrometry.net's own `wcsinfo`, and turns each catalog star into a pixel with its own `wcs-rd2xy`. It calls nothing from the repository's WCS, detector or solver code, so a mistake in one cannot hide in the other [tested: the module's only repository imports are the corpus root and `services.media.guarded_call`, which itself imports only the standard library; importing `services.media` runs its package file and loads `services.science` into the process, and `oracle.py` names none of it]. astrometry.net is installed on this laptop for tests only and is never a dependency of the app; its 4100-series index files (built from Tycho-2) are listed in `data/downloads.json`.

Each photo gets a small, stated set of attempts, in order, until one solves:

| Attempt | Downsample | Image width searched | Source |
|---|---|---|---|
| `ds4-w25-120` | 4 | 25 to 120 deg | the lead's first run, which solved two earlier phone photos in 3 s and 5 s |
| `ds4-hint35` (only when the file has a FocalLengthIn35mmFilm tag) | 4 | 0.8 to 1.25 times the width that tag gives | [proposed] |
| `ds2-w10-120` | 2 | 10 to 120 deg | [proposed]: twice the pixels, so more faint stars, and fields down to a 2x zoom |

Every attempt adds `--crpix-center --tweak-order 3`, as the lead ran it, and is stopped at 60 s of wall-clock time [proposed: twelve times the slower of the lead's two solves]. The `--cpulimit` flag did not stop a long search when the lead first ran the check, so every external program `oracle.py` starts (each `solve-field` attempt, the five quick astrometry.net programs, and `git` for `code_state` with git redirect variables removed) runs under the repository's one guard for a program and everything it starts (`services/media/guarded_call.py`, shared with the clip path and capture-time discovery). The guard starts `solve-field` in a process group of its own and ends that whole group with SIGKILL when the program ends, at the bound, on a stop, and when the measuring process goes away for any reason, a SIGKILL that no code can catch included; an engine left behind by a program that has already exited goes with the group [tested]. In the measuring process SIGTERM, SIGHUP and SIGINT are only noted (a handler that does nothing, with Python's wake-up descriptor) and read at points the code chooses: before each photo, before and while waiting for each attempt, and once more when the command ends. Stopping is then ordinary code: the attempt's call is stopped, the folder is removed, and the run ends; a stop that lands as the program exits is a stop like any other [tested: twenty of twenty]. A signal the measuring process was started to ignore (as `nohup` ignores SIGHUP) stays ignored, and the handlers, the signal mask and the wake-up descriptor the run found are what it leaves. A stop read during the upload phase ends the run once the photo in progress is done. A program that cannot be started and a guard that does not start each end the run with the shared caller's own typed cause; so does a guard ended from outside when its program then ends by itself, and otherwise the program runs on until the attempt's bound, when its group is ended (the shared guard's stated limit) [tested]. The program's output and then its error stream make the attempt's log; solve-field writes every line the log's parser reads to its output, so the order of the two does not change what is read [tested]. Each scratch folder holds a lock file that the measuring process and the attempt's guard hold while they live, so a later start removes what a dead run left and never a live run's folder [tested: a table of endings, each stop signal alone, each ordered pair and all three, before the program starts, while its call starts, while it runs, as it exits leaving a child in its group, and during cleanup; the pairs again by natural timing; a SIGKILL of the measuring process and of the guard; each leaves no process of the group and no guard, with the signal state as found].

Three things changed from the third version of this benchmark, which had a supervisor of its own. A stop ends the group at once with SIGKILL, where the supervisor sent SIGTERM and waited 5 s: everything the engine writes is in the scratch folder, which is removed. A measuring process killed by SIGKILL leaves its attempt's folder, whose lock is then free, and the next start removes it; the supervisor removed it at once. A stop signal sent to the guard itself ends the call even when the measuring process was started with that signal ignored; the guard runs in a session of its own with no terminal, so such a signal is only ever sent to it on purpose.

Each attempt runs in a scratch folder inside the run's folder, which holds the config file, the temporary files and every output and is removed afterwards. Every folder this benchmark removes is made by `oracle.scratch_folder`, which removes exactly the folder that same call made, under a name it minted, and refuses any other [tested]. The bound is wall-clock time, so on a loaded machine an attempt does less work before it is stopped [inference].

astrometry.net writes FITS pixel coordinates, whose first pixel's centre is (1, 1); the repository's detections use array coordinates, whose first pixel's centre is (0, 0). The check subtracts one on each axis [tested on a made-up TAN header: its reference point comes back one pixel less on each axis].

**Judging a claim.** `research/benchmarks/real_photos/score.py` restates the simulated benchmark's rule (`research/benchmarks/phone_photos/score.py`) without importing its truth model. A claim is a `calibrated` solution. For each of its `catalog_matched` findings, the pixel the check's WCS gives that star is compared with the finding's measured pixel; the star is confirmed within max(4 px, 2 FWHM).

| Outcome | Meaning |
|---|---|
| `correct` | the median offset over the claim's matched findings is at most 3 px |
| `imprecise` | over 3 px, but at least half the findings are confirmed |
| `wrong` | under half confirmed, or a claim that names no star |
| `false_solve` | any claim on a tier D photo, whatever the check says |
| `unchecked` | a claim on a photo the check did not solve: never counted as correct |
| `unresolved`, `timeout`, `error` | no claim: not calibrated, stopped at the job's 180 s bound, or the upload or job failed |

**Each finding is also judged by itself**, against the catalog stars to V 8 (the repository's star tiles) that the check's WCS places near its detection [tested]:

| Verdict | Meaning |
|---|---|
| `confirmed` | the named star lies within tolerance of the detection |
| `wrong_star` | it does not, and another catalog star does: the claim names the wrong star |
| `misplaced` | no catalog star is within tolerance; the named star is the nearest one and within twice the tolerance [proposed]: the right star, placed badly |
| `no_star` | no catalog star within tolerance, and the named one is not the nearest or lies further: no star is where the detection is |

Another catalog star counts wherever it lies, inside the frame or not: the stars are taken from the frame and a margin around it of twice the claim's largest tolerance and half a pixel, the farthest a verdict looks, so a wrong star at the frame's edge is not judged misplaced [tested at each edge and corner]. A nearest other star farther than that is the nearest among those stars.

A `wrong_star` or `no_star` finding is a false claim of the product whatever the claim's outcome, and every claim holding one heads the run's summary by photo id. Records keep each finding's star, offset, tolerance, nearest other star and verdict.

**What the check cannot tell.** It judges a position, not a name: a finding is confirmed when the star it names lies where the check puts that star. When two catalog stars lie within tolerance of one detection, it cannot say which of them the detection is. Another star to V 8 falls within tolerance of a random point by chance: about 2.9% per finding at `rp-b-06`'s density (2,928 such stars in its frame, mean tolerance 6.22 px), so a `wrong_star` verdict can, rarely, be chance [measured, run `realsky2-main`].

**Two diagnostics, not the product path.**

1. *GPS time.* The upload path takes a capture time only from EXIF DateTimeOriginal with OffsetTimeOriginal (`services/ingest/metadata.py`). For a photo whose file has a GPS time stamp (GPSDateStamp and GPSTimeStamp, UTC by definition) and a place but no UTC offset tag, the phone photo solver is called directly with the GPS time, as the job's own phone passes call it (the field from the file's 35 mm tag first, when it has one, then the generic fields), under the job's own 180 s bound. Its claim is judged like any other.
2. *Ranking and field.* For a photo the check solved, the repository's own ranking of detections (`_rank_stellar_candidates`, called as `solve_phone_photo` calls it) is scored against the check's WCS: how many of the 65 detections the search uses lie within max(4 px, 2 FWHM) of a catalog star to V 8 (the repository's own star tiles, placed by the check's WCS), against what chance alone would give; and at what rank the brightest stars in the frame sit. Then the diagonal field the job assumes (from the file's 35 mm tag, or the nearest of the solver's eight generic fields) against the check's own, corner to corner.

**Running it.**

```
uv run python -m research.benchmarks.real_photos oracle --label <label>
uv run python -m research.benchmarks.real_photos measure --label <label> [--workers 1] [--oracle-label <label>]
```

Records go under `.cache/solver-bench/real-photos/<label>/` (`upload/`, `oracle/`, `diagnostics/`, then `frames.jsonl`, `summary.json` and `summary.md`); a photo already recorded is not run again, so a stopped run goes on where it stopped. `--workers` is 1 by default and at most 2, for this shared laptop. `ALBEDIAN_REAL_PHOTO_BENCH` moves the whole bench root; the tests point it at pytest's temporary folder, so no test reaches a kept record.

## The check and its limits

- It is one solver. A photo it does not solve is not shown unsolvable, and its failures are not ours to explain; a claim on such a photo is `unchecked`, never correct.
- Its index files cover wide fields only: the 4100 series (Tycho-2) has quads from about 22 arcmin to about 33 deg [verified: data.astrometry.net/4100/ lists 4107 to 4119, and its README names Tycho-2].
- Its records were made in run `realsky2-full` and reused by run `realsky2-main` (same photos, same attempts). It solved 27 of 60 photos: 8 of 13 in tier A, 19 of 22 in tier B, none of the 14 Moon and Sun frames of tier C and none of the 11 tier D frames [measured]. It solved none of the five full-frame 14 to 16 mm frames (`rp-a-01`, `rp-a-02`, `rp-a-03`, `rp-a-08`, `rp-a-09`), each wider than about 95 deg [measured; the cause, lens distortion over so wide a field, is inference]. Of the five earlier phone photos it solved four: `rp-b-01` and `rp-b-02`, as the lead did, and `rp-b-04` (a 5x zoom) and `rp-b-05` (a crop), not `rp-b-03` [measured].
- How finely it judges: the median distance between its paired sources and index stars is 1.3 px over the tier A photos it solved and 1.7 px over tier B; on four photos it is over 3 px (`rp-a-11` 4.0, `rp-a-12` 7.7, `rp-b-08` 3.3, `rp-b-11` 3.2), so the 3 px bound cannot be judged there and their ranking rows below are rough [measured].
- astrometry.net does not state a licence for these index files: its readme points to a file `GETTING-INDEXES` that neither its code repository's top level nor the index folder holds. They are used only on this machine by this check and are never shipped [verified: the pages named in `data/downloads.json`, read 2026-11-11].
- Timings are not evidence of speed: the machine was shared. The one-minute load average after each upload had a median of 20.5 and reached 32.2 in run `realsky2-main` (24.3 and 243.3 in run `realsky2-full`) [measured].

## Outcomes at solve chain revision 47 (run `rev47`)
Run `rev47`, kept under `.cache/solver-bench/real-photos/rev47/` of the `sci-47` worktree (the cache is not in git): branch `kiro/sci-47` at `cb36a1aca`, all 60 photos of `corpus.json` through the upload path, every claim judged against the check's records of run `realsky2-full` (`measure --label rev47 --workers 2 --oracle-label realsky2-full --phases upload,score,diagnose`). All 60 records name `cb36a1aca` and none has uncommitted changes. The branch tip `0259d7e74` adds only two updated tests (below), after the run. Every number in this section is recounted from the run's `frames.jsonl` and `summary.md`; the `search-b` values are from the section below [measured].
| Tier | Photos | Solved by the check | Our statuses | Correct | Imprecise | Wrong | False solves | Unchecked | Stopped at the bound | Median s | Worst s |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 13 | 8 | calibrated 8, unresolved 5 | 4 | 2 | 0 | 0 | 2 | 0 | 28.5 | 50.1 |
| B | 22 | 19 | calibrated 18, predicted_only 1, unresolved 3 | 13 | 2 | 0 | 0 | 3 | 0 | 14.5 | 38.6 |
| C | 14 | 0 | predicted_only 11, unresolved 3 | 0 | 0 | 0 | 0 | 0 | 0 | 22.9 | 54.7 |
| D | 11 | 0 | predicted_only 6, unresolved 5 | 0 | 0 | 0 | 0 | 0 | 0 | 18.1 | 102.0 |
| all | 60 | 27 | calibrated 26, predicted_only 18, unresolved 16 | 17 | 4 | 0 | 0 | 5 | 0 | 18.6 | 102.0 |
The times are longer than in `search-b` (median 14.0 s, worst 84.1 s) and were taken under a different machine load, so they do not measure the change [inference].
**What changed since `search-b`.** Two commits change the solve chain, and solve revision 46 becomes 47 [measured: the lane reports `sci-loss`, `sci-near` and `sci-47`]. Each was first measured alone on its own branch (runs `loss2` and `near`); the combination, run `rev47`, equals `near` on `rp-a-04` and `rp-b-17` and equals `loss2` on `rp-a-07` and `rp-b-01`, so the two do not interact on these photos [measured].
- `767f0681b` (the tag's field first): a tagged photo is searched at its tag's field with the wide gate (0.85 deg, 110 stars) over the whole pool first, as before revision 46. The narrow gate and catalog for a field under 60 deg, and then the rungs, run only in a third call, after the tag's two passes and the generic search have failed (`tag_fallbacks`), then the plate solver as before. Callers that sweep fields keep the narrow search. A rung or narrow pose is kept only where it passes the same gate. In the lane's single-photo toggles `rp-a-07` was held back by the rungs fallback, `rp-b-01` by the narrow gate and catalog growth, and the generic search before the fallbacks gave their `combined2` counts back [measured: toggles in the lane `sci-loss`; inference for the generic search being what returns them].
- `cb36a1aca` (the principal point on the grown look): when the grown association's look is refused and trained on more pairs than the first look, the second fit with the principal point freed is made on the grown look's pairs, still only from 16 training pairs and through the unchanged gate. `BROWN_K1_BOUND` and `BROWN_K2_BOUND` become named constants with their old values, so no behaviour changes there. Before, the second fit ran only on the first look, which had trained on 6 pairs, so it never ran on `rp-a-04` [measured: the lane `sci-near`'s probe of `_held_out_look`, not committed].
- No gate number changed: at least 6 held-out inliers, a median of at most 3.0 px, every refusal and every label stay as they were [verified: the diffs of both commits touch no gate constant; AUDIT has not read them yet]. The two commits add no new numeric threshold except the 16 training pairs that the second fit already required.
- Two tests from neither lane broke on the combination and were updated in `0259d7e74`: the tagged still cases of `tests/integration/test_bin_large_stills.py` (three phone searches) and the 60 deg case of `tests/integration/test_own_moment_fallback.py` (three calls, only the last with `tag_fallbacks`) [measured: the lane report]. Neither file was rerun inside the full test halves.
**Photos gained, one** [measured]:
- `rp-a-04`: unresolved at revision 46, now calibrated and correct: 36 of 36 findings confirmed, median offset 1.45 px, worst 17.65 px, 26 of 26 held-out pairs inside the radius at a median of 1.93 px against the 3.0 px gate, check residual 1.639 px. At revision 46 the pose was right (0.2 deg from the check's) and the gate refused it at 3.72 px. The probe on the grown look (48 pairs, 20 for training, 25 held out) gave a median of 3.45 px with the principal point fixed and 1.93 px with it freed, and wider radial bounds alone gave 3.07 px, still refused. So the residual was mainly a decentred lens, a little lens depth [measured: the lane `sci-near`; the reading is inference]. A change of the radial bound `BROWN_K2_BOUND` is the next lens question, and it was not tested on the 60 photos [open].
**Findings recovered on photos that were already calibrated** [measured]:
| photo | `combined2` | `search-b` | `rev47` |
|---|---|---|---|
| `rp-a-07` | 14 | 12 | 14 (14 of 15 held out, median 1.63 px, correct) |
| `rp-b-01` | 43 | 39 | 43 (32 of 33 held out, median 1.15 px, correct) |
| `rp-b-16` | 43 | 38 | 38 (not recovered) |
| `rp-b-17` | not recorded here | 45 | 52 (35 of 35 held out, median 1.37 px, correct) |
`rp-a-07` and `rp-b-01` return to their `combined2` counts, so eight of the eleven findings that `search-b` lost are back. `rp-b-16` is not recovered: with the rungs fallback switched off in a single-photo toggle it gave 43, but the job still takes 38, and which call of the job gives 38 is not traced [open]. `rp-b-17` gains 7 findings (45 to 52, held-out inliers 28 to 35) and its cause is untraced [open]: the lane's reading is that the same second fit now runs on its grown look, which was not checked [inference]. All four photos are still correct, with no misplaced, wrong star or no star finding.
**Findings:** confirmed 604 to 653, misplaced 14 to 14, wrong star 2 to 2, no star 17 to 17. The 49 more confirmed are 36 on `rp-a-04`, 2 on `rp-a-07`, 4 on `rp-b-01` and 7 on `rp-b-17` [measured]. The one photo with a wrong star finding is still `rp-a-12`.
**Tried overnight and not kept** [measured in each lane's own worktree; nothing below is in this solve chain]:
- *Crowded-tile ranking* (lane `sci-pool2`, nothing committed): a tile of the ranker's 6 by 6 grid holding more than twice the median tile's detections (and at least 11) had its scores scaled by 0.005, so city lights and dense fields stop filling the pool. Offline it moved the top 65 on a star on `rp-b-13` from 2 to 15 and on `rp-a-13` from 43 to 52, and lowered it on `rp-b-01` from 55 to 51. On the 60 photos (run `pool2`) it calibrated 22 against 25: `rp-a-12` and `rp-a-05` (both imprecise at `search-b`) and `rp-a-02` (unchecked) were lost, confirmed findings fell from 604 to 568, and `rp-b-13` still did not calibrate. It lost no photo the check judged correct and made no wrong claim, and it cut the findings that are false claims (no star 17 to 5, wrong star 2 to 1), but three calibrated photos and 36 net confirmed findings are the price, so it was not committed [measured; the reading that dense Milky Way tiles lose their stars is inference]. The diff is kept as `.lead/kiro-overnight/sci-pool2-crowded-tile.diff`, outside the repository.
- *A blind catalog scaled to the field* (lane `sci-narrow`, measurement only): `rp-a-13` has a tag of 41.7 deg against the check's 30.4 deg. From 400 to 3000 catalog stars, the top 24 pool detections on a catalog star rise from 2 to 9, and true triangles enter the triangle set at about 1200 stars (26 of 56) and thin out beyond it. The sweep still fails the margin: at 1200 stars its best poses at 23 fields score 7 to 12 of the 24 detections, every one of them 40 to 120 deg from the true pose, while the true pose can score at most 8. A deeper catalog raises the wrong poses' chance counts as fast as the true count, so the 1.5 times margin cannot be met; runs at 1000, 1200 and 1500 stars stayed unresolved [measured]. A score weighted by brightness, or a likelihood ratio against the chance rate at the catalog's density, is the untried next step and would have to keep the gate, the 1.5 times margin and the floor of 7 [proposed].
- *`rp-b-19`'s floor of 7* (lane `sci-near`, no code change): the right pose scores 6 of the first 24 detections within 0.42 deg of the 400 star catalog, and poses at neighbouring fields that are not the check's score 5 to 7. So 6 is within what chance poses reach on 24 detections, and the floor of 7 refusing it is the floor doing its job. Lowering the floor is excluded [measured; inference for the reading]. Of the pool's 65 detections 49 lie on stars, yet none of its five brightest catalog stars is in the ranked pool though all five are detected, which points at the pool and not at the gate [measured; the pool reading is inference and was not tested].
- *`rp-b-13`'s pool*: of 2,624 detections, 2 of the top 65 are on a catalog star, and the top 65 all lie low in the frame (median at 0.95 of its height): ground lights. The bottom tenth of the frame holds 609 detections and 1 star. Among the first 30 detections ranked above 0.85 of the height, 17 are on a catalog star, so the sky stars are detected and the ground lights keep them out of the pool. No catalog change solves it, and the crowded-tile ranking above did not [measured: lanes `sci-narrow` and `sci-pool2`].
**Why the six photos the check solved still do not calibrate** [measured from the run's statuses and diagnostics; the readings are inference]. Five are `unresolved` (`rp-a-11`, `rp-a-13`, `rp-b-11`, `rp-b-18`, `rp-b-19`) and one is `predicted_only` (`rp-b-13`). `rp-a-04` is no longer on the list.
- `rp-a-13` (tag 41.7 deg, check's field 30.4 deg): the count score cannot separate the true pose from chance poses at any catalog size tried, see above. It needs a different score, not a catalog.
- `rp-b-19` (tag 77.4 deg, check's field 77.5 deg): the right pose scores 6, under the floor of 7, and chance poses score as much, see above.
- `rp-b-13` (tag 81.6 deg, check's field 33.7 deg): the pool is ground lights, see above. The pool is a detector and ranking question.
- `rp-a-11`, `rp-b-11`, `rp-b-18`: in this run the ranked pool is mostly stars (65 of 65 on a catalog star to V 8 on `rp-a-11`, 23 of 65 on `rp-b-11`, 50 of 65 on `rp-b-18`), so the earlier reading that these three have too few stars in the pool holds for `rp-b-11` only, and the cause for `rp-a-11` and `rp-b-18` is not settled [open]. On `rp-b-18` the off-star pool detections are saturated blobs of 12 to 38 px full width at the frame's lower left; on `rp-b-11` many of the off-star detections lie where the check's own pose drifts by 14 to 28 px, so their label is unreliable there [measured: the lane `sci-pool2`; inference for the readings].
- Of the 27 photos the check solved, 21 are calibrated (17 correct, 4 imprecise) and these 6 are not; none of the 33 the check did not solve is judged, and the 5 calibrated ones among them are unchecked [measured].
**Audit and limits.** The Kiro auditor passed the unit (verdict `sci-47`): tests fail on the parent and pass on the candidate, 14 of 15 mutants are killed, the new properties pass under 20 seeds, every calibrated record keeps at least 6 held-out inliers at a median of at most 3.0 px, and a rerun of `rp-a-04`, `rp-a-07`, `rp-b-01`, `rp-b-17` and `rp-a-06` matches the records [measured: the verdict]. The surviving mutant is a test gap: no test checks the gate width the wide search uses for a tag under 60 deg [open]. The lane ran `tests/science` and `tests/media` (4325 passed, 5 skipped, 2 xfailed), `tests/integration` in two halves, `pnpm typecheck`, `pnpm test` (7608 tests passed), `pnpm verify:contracts` and `pnpm verify:docs`; it did not run `pnpm build`, and four SIGINT tests failed under the background runner and passed in the foreground [measured: the lane report]. The commits `767f0681b` and `cb36a1aca` carry mutant checks from their own lanes (six mutants all killed on the second fit's test file, five on the hinted-field file; a sixth hinted-field mutant was not run alone) [measured: the lane reports; not re-run by AUDIT].
## Outcomes at solve chain revision 46 (run `search-b`)
Run `search-b`, kept under `.cache/solver-bench/real-photos/search-b/` of the `sci-search` worktree (the cache is not in git): branch `kiro/sci-search` at `cad90ed96` (parent: main at `afe197532`), all 60 photos of `corpus.json` through the upload path, every claim judged against the check's records of run `realsky2-full` (`measure --label search-b --workers 2 --oracle-label realsky2-full --phases upload,score,diagnose`). All 60 records name `cad90ed96` and none has uncommitted changes; the run's `summary.json` lists no wrong or false-solve claim, and no job timed out or errored [measured; AUDIT's verdict `sci-search`, item 6]. Every number in this section is recounted from the run's `frames.jsonl` and `summary.md`; the `combined2` values are from the section below and the lane's report.
| Tier | Photos | Solved by the check | Our statuses | Correct | Imprecise | Wrong | False solves | Unchecked | Stopped at the bound | Median s | Worst s |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 13 | 8 | calibrated 7, unresolved 6 | 3 | 2 | 0 | 0 | 2 | 0 | 19.2 | 23.8 |
| B | 22 | 19 | calibrated 18, predicted_only 1, unresolved 3 | 13 | 2 | 0 | 0 | 3 | 0 | 9.4 | 24.1 |
| C | 14 | 0 | predicted_only 11, unresolved 3 | 0 | 0 | 0 | 0 | 0 | 0 | 15.8 | 32.6 |
| D | 11 | 0 | predicted_only 6, unresolved 5 | 0 | 0 | 0 | 0 | 0 | 0 | 14.8 | 84.1 |
| all | 60 | 27 | calibrated 25, predicted_only 18, unresolved 17 | 16 | 4 | 0 | 0 | 5 | 0 | 14.0 | 84.1 |
**What changed since `combined2`.** Three commits change the solve chain, and solve revision 45 becomes 46 [measured: the lane's report; verified: AUDIT's verdict, item 9]. The restore and playback revisions and their digests are unchanged.
- `f6fa54e33` (hinted search, a photo with a capture time and a place): below 60 deg the horizon search's angle gate shrinks with the field (0.85 deg at 60 deg and above) and its catalog grows with the square of the shrink, to at most 1000 stars; the refinement's lower field bound goes from 25 deg to 5 deg; and a photo with a camera tag is searched at the tag's field and at 0.97, 1.03, 0.94 and 1.06 times it. The rungs, the 60 deg threshold and the 1000 cap are [proposed].
- `aaf7a34ae` (blind search): where the search's own count keeps no pose, the sweep's best pose per field is compared again by how many of the first 65 ranked detections lie within 0.42 deg of any tile star to V 6.0 (`BLIND_VERIFY_V`, `BLIND_VERIFY_DETECTIONS`). The best pose is kept only if its own count is at least 7 and it stands out 1.5 times over any pose more than 5 deg away, and then goes through the unchanged gate. The 6.0 and the 65 were chosen on these 60 photos [proposed].
- `cad90ed96` (the rungs as a fallback): the tag's own field is searched first, and the four rungs only where that gives no pose or a pose the gate refuses; a rung pose is kept only if it passes the same gate. A first run of this fallback failed 24 of 60 jobs because the second search restarted the job's candidate count, which the runner refuses; the count now continues from the first search, a test pins it, and the records of that run were discarded [measured: the lane's report]. The commit `c492880f9` between them is the blind search's test commit.
- No gate number changed: the held-out rule (at least 6 inliers, a median of at most 3.0 px), every refusal and every label stay as they were [verified: AUDIT's verdict, item 4]. There are two new ways to reach the gate (the rung poses, the blind sweep's second comparison), each bounded by the same gate; the chance rate of the extra trials is bounded only by this corpus (0 wrong, 0 false solves in 60) and is not proven [inference: AUDIT's verdict, item 5].
**Photos gained, three** [measured]:
- `rp-a-06`: correct, 33 of 33 findings confirmed, median offset 0.83 px, worst 4.31 px, 22 of 24 held-out inliers at a median of 1.58 px, check residual 0.686 px. Its tag states a field 3.2% wider than the check's, more than the old horizon search tolerated; a field 1.4% to 3.8% narrower than the tag found the check's pose in the lane's earlier try, and the rung at 0.97 times the tag falls in that range [measured for the earlier try; inference that the rung is what finds it here]. The blind comparison alone also calibrates it (every finding confirmed, run `blind`), and by its count the right pose stands 3.0 times over the next, where the search's own count gave 1.25 [measured: the lane's reports].
- `rp-b-04`: imprecise, 29 of 29 findings confirmed, median offset 3.18 px (over the 3 px line, so not correct), worst 8.29 px, 16 of 22 held-out inliers at a median of 2.43 px, check residual 0.835 px. A 19.9 deg zoom whose tag is right (0.1%). Two causes stopped it before: the 0.85 deg gate and the 110-star catalog suited a wide frame, and the refinement's field bound of 25 deg forced a wrong scale [measured: the lane's report]. AUDIT's mutant that removes the gate's shrink gives `predicted_only` after 184 s on this photo, so the shrink carries the result [verified: AUDIT's verdict, item 2].
- `rp-b-07`: calibrated and unchecked (the check did not solve it): 16 catalog_matched findings, 14 of 16 held-out inliers at a median of 2.07 px and a p95 of 4.54 px, so the claim has no independent judgement and counts in none of correct, imprecise or wrong. It calibrated on 29 November, was lost on 2 December in the combination of the detector and ranking changes, and is calibrated again [measured]. Pixel support, from AUDIT's own fit of rotation, focal length and one radial term to the record's 16 matches, with each star left out in turn and its predicted place read in the raw luma against 300 copies of the same stars shifted by 40 to 120 px [measured: AUDIT's verdict, item 8]:
| star | predicted place from its detection | snr at the predicted place | the shifted copies |
|---|---|---|---|
| Hamal | 2.5 px | 14.4 | 99th percentile 3.7 |
| Sheratan | 0.9 px | 14.1 | 99th percentile 4.0 |
| Tabit | 1.0 px | 12.4 | 99th percentile 10.5, maximum 13.4 |
| Aldebaran | 0.9 px | 12.9 | not reported |
| Menkar | 3.1 px | 10.7 | 99th percentile 3.3 |
The fit's rms over all 16 matches is 1.33 px. Five bright named stars predicted without their own detection to within 3.1 px, each at snr 10 to 14, support the pose. This is support, not proof: the check cannot solve the photo, Tabit's snr lies inside the shifted copies' tail so it is weak alone, and the table is for one pose [inference]. An earlier lane's pixel test of the same pose (71% of the catalog stars to V 4.5 above the shifted copies' 95th percentile) points the same way [measured: the lane `sci-b07`]. The label stays `unchecked`.
**Confirmed findings lost on photos that were already calibrated, three** [measured, counts recounted from this run's records]:
| photo | `combined2` | `search-b` |
|---|---|---|
| `rp-a-07` | 14 | 12 |
| `rp-b-01` | 43 | 39 |
| `rp-b-16` | 43 | 38 |
Each is still correct, with no misplaced, wrong star or no star finding. Eleven confirmed findings are lost on the three, and none is gained on any photo already calibrated. The cause is not diagnosed [open]. The lane's reading [inference] is that the whole pool, the narrow gate and the refinement bound, which `search-b` shares with the hinted run, are the remaining difference, because the rungs as a fallback restored `rp-b-02`, `rp-b-09`, `rp-b-10` and `rp-b-22` to their `combined2` counts (47, 36, 26 and 58) and `rp-b-10` to its 2.29 px residual (the hinted run, with the rungs always searched, had put it at 2.95 px, inside the 3.0 gate). It was not measured further.
**Findings:** confirmed 553 to 604, misplaced 14 to 14, wrong star 2 to 2, no star 17 to 17. The 51 more confirmed are 62 on the two newly judged photos (`rp-a-06` 33, `rp-b-04` 29) less the 11 lost on the three photos above [measured]. The one photo with a wrong star finding is still `rp-a-12`.
**Why the other seven photos the check solved still do not calibrate** [measured: the lane `sci-blind`'s pool and catalog counts from the check's pose, for the sweep and the run's records for the statuses; the readings are inference]. Six are `unresolved` (`rp-a-04`, `rp-a-11`, `rp-a-13`, `rp-b-11`, `rp-b-18`, `rp-b-19`) and one is `predicted_only` (`rp-b-13`).
- `rp-a-04` (no place; tag none, check's field 78.8 deg): the sweep finds the right pose (0.2 deg from the check's). By the new count it stands 1.86 times over the next, so it reaches the gate, and the gate refuses it: 15 of 15 held-out stars inside the gate's radius but a median of 3.72 px against the limit of 3.0 px. The gate did not change. The reading is a correct pose with a lens fit too loose to reach 3 px, a lens or principal-point question and not a search one [inference].
- `rp-b-19` (no place; tag 77 deg, check's 77.5 deg): the start search finds the right pose (0.35 deg from the check's) with 6 detections, under the floor of 7, so it returns none. By the new count it would stand 1.73 times over the next, but the floor was left alone, and a throwaway try of the start field in the sweep still returned nothing [measured; the floor was not changed].
- `rp-a-11`, `rp-b-11`, `rp-b-18` (no place): the pool is the problem. Of the top 24 detections only 6, 4 and 2 lie on any catalog star to V 8, and only 1, 1 and 2 on one of the 400 blind catalog stars, so no true triangle of three pool detections exists. On `rp-a-11` the brightest stars (V 0.1, 1.0, 1.2, 1.5, 1.9) have no pool detection within 285 to 1600 px. That is detection and ranking, not the search [measured; inference for the reading].
- `rp-a-13` (no place; tag 42 deg, check's 30.4 deg): the frame holds 19 stars to V 5.5, 2 of them among the 400 blind catalog stars, and 0 true triangles. Catalog coverage at a narrow field [inference]. A blind catalog of 3000 stars on this photo and two others was tried in a throwaway script: all stayed unresolved and took 127 to 178 s against about 15 s, and it is not in the product [measured: the lane `sci-blind`].
- `rp-b-13` (place and time; tag 82 deg, check's 33.7 deg, +142%): `predicted_only`. Of the 65 pool detections 2 lie on a catalog star, 4 of the 10 brightest stars are detected and left out of the pool and 3 are not detected; the lane `sci-hinted` found it is not a fault of the hinted search, and `sci-fov` found it fails even with the true field. It is a pool and ranking problem [measured: the lanes `sci-hinted` and `sci-fov`; inference for the reading]. The time zone, clock error and pose prior of its predicted sky were not measured [open].
- Of the 27 photos the check solved, 20 are calibrated (16 correct, 4 imprecise) and these 7 are not; none of the 33 the check did not solve is judged, and the 5 calibrated ones among them are unchecked [measured].
The next blockers the lanes name [inference]: `rp-a-04`'s 3.72 px at the gate, `rp-b-19`'s floor of 7, the pool for `rp-a-11`, `rp-b-11` and `rp-b-18`, and a catalog that grows with a narrow field (which needs triangles built per scale and a null check on 60 photos) for `rp-a-13`, `rp-b-13`.
**The null margin of the blind comparison is small** [measured: the lane `sci-blind`, blind-only solve, every field's best pose over 60 photos]: the best wrong or unknown poses stand 1.46 times (`rp-c-14`) and 1.45 times (`rp-c-05`) over the next, under the 1.5 factor; every check-solved photo whose best pose was wrong stood at most 1.12 times at V 6.0. The 38 photos the check could not solve cannot be called right or wrong, so a pass on one of them would be unverifiable, and none passed the stand-out and the gate in the full run. V 6.0 was chosen for the larger null margin on these same 60 photos, and no held-out data exist beyond them [inference]. AUDIT did not reproduce the 1.46 against 1.5 statistic [verified: AUDIT's verdict, "Not checked"]. With the hinted search in, the blind comparison adds nothing on these 60 photos (run `search-a`, hinted and blind, equals run `hinted` photo by photo); it is the only path to `rp-a-06` for a photo with no usable tag [inference].
**Audit and limits** [verified: AUDIT's verdict `sci-search`, PASS on `cad90ed96`]: the new tests fail on the parent (39 of 41) and pass on the tip; 20 of 23 mutants were killed; the three survivors are test gaps and not product defects (the gate shrink at a narrow field has no wrong-pose trap in a unit test, the rung step's `passed_gate` check is not pinned by a failing case, and a caller-swept field is not pinned); the held-out gate, the refusals and the labels are untouched; `rp-a-06`, `rp-b-04`, `rp-b-07`, `rp-b-10` and `rp-b-02` were rerun at `cad90ed96` in a fresh worktree and match the records in status, matched count, held-out inliers, residual, field, findings and star positions. The other 55 lines are the lane's records, and the lane's `combined2` per-photo records were not rechecked by AUDIT [measured].
## Outcomes on main on 2 December (run `combined2`)
Run `combined2`, kept under `.cache/solver-bench/real-photos/combined2/` of the `sci-combined` worktree (the cache is not in git): main at commit `d693352b8` on 2 December, all 60 photos of `corpus.json` through the upload path, every claim judged against the check's records of run `realsky2-full`. All 60 records name that commit and none has uncommitted changes. The one-minute load average recorded before each photo had a median of 6.3 and reached 7.1 [measured]. Its settings were those of the lane's run `combined` (`measure --workers 2 --oracle-label realsky2-full --phases upload,score,diagnose`, the label changed) [inference: the lane's report gives the command for `combined` only]. Every number in this section is recounted from the run's `frames.jsonl` and `summary.md`.
| Tier | Photos | Solved by the check | Our statuses | Correct | Imprecise | Wrong | False solves | Unchecked | Stopped at the bound | Median s | Worst s |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 13 | 8 | calibrated 6, predicted_only 1, unresolved 6 | 2 | 2 | 0 | 0 | 2 | 0 | 17.6 | 26.4 |
| B | 22 | 19 | calibrated 16, predicted_only 3, unresolved 3 | 13 | 1 | 0 | 0 | 2 | 0 | 10.8 | 24.9 |
| C | 14 | 0 | predicted_only 11, unresolved 3 | 0 | 0 | 0 | 0 | 0 | 0 | 14.9 | 31.9 |
| D | 11 | 0 | predicted_only 6, unresolved 5 | 0 | 0 | 0 | 0 | 0 | 0 | 15.3 | 36.7 |
| all | 60 | 27 | calibrated 22, predicted_only 21, unresolved 17 | 15 | 3 | 0 | 0 | 4 | 0 | 14.0 | 36.7 |
**What changed since 29 November.** Four commits changed the solver code between the two runs, and a fifth added tests [measured: the lane's report]:
- `d4c578328`, the plateau source in `services/science/detector.py`: a connected group of at least 60 pixels at 0.95 of the top code or more becomes one saturated source at its centre, where the ordinary peak path had split a flat top just under the top code into two side peaks 7.5 px either side of the star. The 60 px and 0.95 are [proposed]; a first try with 12 px calibrated one more photo in a run but lost the check's calibration of `rp-b-01`, so it was not kept [measured: the lane's run `after`].
- `87484ceb2`, the flat tie break in `_rank_stellar_candidates` (`services/science/phone_photo_solver.py`): where the 5x5 patch is flat (peak share at most 0.045), the pool score is multiplied by 1 plus half the share of light outside the patch, at most 1.5, so a flat star never passes one that scores over 1.5 times more. The 0.5 is [proposed]. Neither the held-out gate nor any refusal changed.
- `722486c98`, the resolution of the two changes: solve revision 45 and the repinned producer digests.
- `dc96ebc63`, restore revision 25 (pipeline version 1.25.0): the restore path calls the same detector, so its stars can change on a frame with a plateau, and the first audit of the unit failed it for leaving revision 24 [verified: AUDIT's verdict `sci-combined`, item 1]. `d693352b8` adds tests for the plateau and tie numbers.
Compared photo by photo with the 29 November run [measured]:
- Gained, five photos: `rp-a-01` and `rp-a-02` (calibrated, unchecked; `rp-a-01` on 6 held-out inliers, the minimum the gate allows), `rp-a-07` (correct, 14 of 14 findings confirmed, median offset 0.63 px), `rp-a-12` and `rp-a-05` (both imprecise, below). Neither change alone calibrated `rp-a-05` [measured: the lane's runs `after60` and `rank-b`].
- Lost, one photo: `rp-b-07`, calibrated and unchecked on 29 November, now `predicted_only`. AUDIT reproduced that it calibrates with either change alone and is `predicted_only` only with both, so the loss is an interaction of the two changes [verified: AUDIT's verdict `sci-combined`, item 7]. The mechanism beyond that pair is not diagnosed [open]. It was an unchecked photo, so no check-correct calibration is lost.
- `rp-b-08` moves from imprecise to correct: its median offset from the check goes from 3.05 px to 2.93 px, across the 3 px line. The check's own residual there is 3.31 px, so the line cannot be judged on this photo, and the move is noise at the line, not a gain [inference]. The 13 photos judged correct on 29 November stay correct, `rp-b-15` stays imprecise, and the other 16 photos calibrated then (all but `rp-b-07`) stay calibrated [measured].
- Findings: confirmed 479 to 553, misplaced 11 to 14, wrong star 0 to 2, no star 7 to 17. Of the 74 more confirmed, 43 are on the three newly judged photos (`rp-a-07` 14, `rp-a-05` 18, `rp-a-12` 11) and the rest on photos that were already calibrated, where names moved (`rp-b-17` 20 to 45, `rp-b-10` 20 to 26, `rp-b-21` 29 to 25). The 12 more wrong star and no star findings are the 15 in `rp-a-12` (9) and `rp-a-05` (6), less 3 that `rp-b-15` no longer has (6 to 3); `rp-b-05` keeps 1 [measured].
- Acceptance rule of the lane [measured]: 0 wrong, 0 false solves, no check-correct calibration lost.
**The `rp-a-05` and `rp-a-12` disputes.** Both photos clear the held-out gate as written: `rp-a-05` has 18 held-out inliers at a median of 2.29 px, `rp-a-12` 23 at 1.22 px (the rule is at least 6 and at most 3.0 px) [measured]. The check judges both imprecise: `rp-a-05` has 18 of 27 findings confirmed, 3 misplaced and 6 with no star, a median offset of 3.39 px, a worst of 65.30 px and a check residual of 1.88 px; `rp-a-12` has 11 of 22 confirmed, 2 misplaced, 2 wrong star and 7 no star, a median offset of 8.61 px, a worst of 113.00 px and a check residual of 7.74 px [measured]. Pixel crops and a signal to noise statistic (peak within 3 px over the MAD of an annulus; the disagreement is not decided by the gate, which uses the product's own detections) were read at both positions by the lane and, with its own script, by AUDIT [measured: AUDIT's verdict `sci-combined-v2`, item 8]:
- `rp-a-05` (noise 95th percentile 4.0): all 27 product positions sit on a star at snr 37 to 73. Dubhe reads 42.9 at the product position and 0.3 at the check's, Phecda 52.5 and 1.0, `gaia-dr3-1683014206596170240` 72.5 and 0.7, `gaia-dr3-849917888362404224` 37.5 and 1.1. Megrez reads 69.5 and 42.2: a different, fainter star lies at the check's position, 65 px away. In the crop of Dubhe a bright star sits under the product's circle and blank sky in the check's.
- `rp-a-12` (noise 95th percentile 4.9): `hip-77952` reads 20.9 at the product position and 4.0 at the check's, `hip-52727` 17.1 and 0.8, `hip-50371` 18.6 and 1.3, `gaia-dr3-5364580148905328256` 18.0 and 2.0, `gaia-dr3-5253796346624992128` 13.8 and 3.4. In the crop of `hip-77952` the check's circle lies 113 px away, beside the edge of another star.
- Reading [inference]: a star lies under every disputed product position and none lies under the check's, so the disputed names are not invented, and the check's pose is off over part of both frames. The check's offsets from the product grow toward the frame edge (to 117 px on `rp-a-05`, to 113 px on `rp-a-12`).
- `rp-a-05` is well supported: the product's pose explains the 5 of 6 brightest catalog stars (V up to 2.5) that are in frame, against 0 under the check's pose, and 44 to 52% of catalog stars to V 7 have a detection within 4 px under the product pose, against 28 to 33% under the check's (chance 2 to 3%) [measured: the lane]. Its sixth, at V 2.3, is empty under both poses beside a ground silhouette, unexplained [open].
- `rp-a-12` is weaker: 44 to 49% against 9 to 15% (chance 1 to 2%), but the 12 catalog stars of V 2.5 or brighter are present under neither pose, the held-out inliers of the earlier run sat 22 of 28 in one quadrant, and the product's own detections are not independent of the gate [measured: the lane; AUDIT's verdict item 9]. It stays labelled disputed and not independently verified. The benchmark scores both photos imprecise and that scoring stands [verified: AUDIT's verdict `sci-combined-v2`, item 9, which recommends it].
- A third solver (astrometry.net with a higher distortion order, or a hand solve of a few named stars) on `rp-a-12` has not been run [open].
- No refusal was added for these two photos: no rule the lane found rejects them without also rejecting check-correct photos such as `rp-a-10` [measured: the lane's tests of hull area and star count].
Both audits are [verified] from AUDIT's verdicts `sci-combined` (FAIL: stale restore revision, surviving mutants on the plateau and tie numbers) and `sci-combined-v2` (PASS on `d693352b8`; it reran `rp-a-05`, `rp-a-12`, `rp-a-07` and `rp-b-14` and got the same matches, pixels and held-out flags). Only those four photos were rerun by AUDIT; the other 56 lines are the lane's records [measured].
## Outcomes on main on 29 November (run `submission-count-principal-point-again`)

Run `submission-count-principal-point-again`, kept under `.cache/solver-bench/real-photos/submission-count-principal-point-again/`: main at commit `3d9b8f0fc` on 29 November, all 60 photos of `corpus.json` through the upload path with one worker, every claim judged against the check's records of run `realsky2-full`. Every record names that commit, the run started with no uncommitted changes, and the product's optional astrometry.net stage was off (`ALBEDIAN_ASTROMETRY_NET` unset); the one-minute load average was 11.0 at its start. A first run of main at `50b47b3e5` (run `submission-count-principal-point`, the same solve chain: the commits between them change only the web app, docs and the README) gave every claim, name and verdict the same, only its times differing; it began while the machine was coming down from a far higher load, its records' fifteen-minute load average up to 75.7, so its times are not given here. In this run the one-minute load average recorded around each photo had a median of 17.4 and reached 90.9 once, at `rp-c-08` [measured]. Only the upload and score phases ran:

```
uv run python -m research.benchmarks.real_photos measure --label submission-count-principal-point-again --workers 1 --oracle-label realsky2-full --phases upload,score
```

| Tier | Photos | Solved by the check | Our statuses | Correct | Imprecise | Wrong | False solves | Unchecked | Stopped at the bound | Median s | Worst s |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 13 | 8 | calibrated 1, predicted_only 2, unresolved 10 | 1 | 0 | 0 | 0 | 0 | 0 | 21.1 | 33.2 |
| B | 22 | 19 | calibrated 17, predicted_only 2, unresolved 3 | 12 | 2 | 0 | 0 | 3 | 0 | 13.7 | 32.6 |
| C | 14 | 0 | predicted_only 11, unresolved 3 | 0 | 0 | 0 | 0 | 0 | 0 | 22.7 | 33.2 |
| D | 11 | 0 | predicted_only 6, unresolved 5 | 0 | 0 | 0 | 0 | 0 | 0 | 15.8 | 33.6 |
| all | 60 | 27 | calibrated 18, predicted_only 21, unresolved 21 | 13 | 2 | 0 | 0 | 3 | 0 | 18.6 | 33.6 |

The solver change since run `submission-count-blind-sweep` is principal-point-second-fit-one (`76f82a3b7`, solve revision 37), which looks again at a refused pose's kept look with the principal point freed when it trained on at least 16 pairs, and keeps the result only where the unchanged gate passes it. One more photo calibrates: `rp-b-21`, judged correct with 29 of 29 findings confirmed, no finding misplaced, wrong or without a star, a median offset of 2.24 px, a worst of 4.57 px and a check residual of 1.703 px. Compared name by name, the 17 photos of the run before keep every name and every verdict, so their rows in the next section stand as they are, and the misplaced and no star findings listed there are the same 11 and 7 [measured]. Of the 27 photos the check solves, 15 calibrate here [inference: the calibrated photos less the unchecked ones].

## Outcomes on main on 28 November (run `submission-count-blind-sweep`)

Run `submission-count-blind-sweep`, kept under `.cache/solver-bench/real-photos/submission-count-blind-sweep/`: main at commit `4e5beba316` on 28 November, all 60 photos of `corpus.json` through the upload path with one worker, every claim judged against the check's records of run `realsky2-full`. Every record names that commit, the run started with no uncommitted changes, and the product's optional astrometry.net stage was off (`ALBEDIAN_ASTROMETRY_NET` unset); the one-minute load average was 9.1 at its start. A first run of the same commit an hour before, under a label that names the commit, gave every claim, name and verdict the same, only its times differing [measured]. Only the upload and score phases ran:

```
uv run python -m research.benchmarks.real_photos measure --label submission-count-blind-sweep --workers 1 --oracle-label realsky2-full --phases upload,score
```

| Tier | Photos | Solved by the check | Our statuses | Correct | Imprecise | Wrong | False solves | Unchecked | Stopped at the bound | Median s | Worst s |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 13 | 8 | calibrated 1, predicted_only 2, unresolved 10 | 1 | 0 | 0 | 0 | 0 | 0 | 26.0 | 45.2 |
| B | 22 | 19 | calibrated 16, predicted_only 2, unresolved 4 | 11 | 2 | 0 | 0 | 3 | 0 | 14.3 | 34.6 |
| C | 14 | 0 | predicted_only 11, unresolved 3 | 0 | 0 | 0 | 0 | 0 | 0 | 14.6 | 24.9 |
| D | 11 | 0 | predicted_only 6, unresolved 5 | 0 | 0 | 0 | 0 | 0 | 0 | 13.6 | 26.8 |
| all | 60 | 27 | calibrated 17, predicted_only 21, unresolved 22 | 12 | 2 | 0 | 0 | 3 | 0 | 16.8 | 45.2 |

The solver changes since run `submission-count-f783fdc9a` are blind-sweep-one (`2a1d4adeb`, solve revision 36), which sweeps the blind search over fields of view when its start finds no pose the gate passes, and the pairing reach read from one KD-tree (`38323db8e`, which by its own account leaves every reach, pair and solution unchanged). Five more photos calibrate: `rp-b-03`, `rp-b-05`, `rp-b-15`, `rp-b-17` and `rp-b-20`. Compared name by name, the 12 photos of the run before keep every name and every verdict; the 75 new names are in `rp-b-05` (24), `rp-b-15` (31) and `rp-b-17` (20) [measured]. Of the 27 photos the check solves, 14 calibrate here [inference: the calibrated photos less the unchecked ones].

| Photo | Tier | Judged | Findings confirmed | Misplaced | Wrong star | No star | Median offset px | Worst offset px | Check residual px |
|---|---|---|---|---|---|---|---|---|---|
| `rp-a-10` | A | correct | 19 of 19 | 0 | 0 | 0 | 0.81 | 2.58 | 0.825 |
| `rp-b-01` | B | correct | 42 of 42 | 0 | 0 | 0 | 2.25 | 3.14 | 1.876 |
| `rp-b-02` | B | correct | 46 of 46 | 0 | 0 | 0 | 2.46 | 6.00 | 2.286 |
| `rp-b-03` | B | unchecked | not judged | | | | | | |
| `rp-b-05` | B | correct | 20 of 24 | 3 | 0 | 1 | 1.85 | 9.26 | 1.411 |
| `rp-b-06` | B | correct | 19 of 20 | 1 | 0 | 0 | 3.00 | 8.25 | 2.294 |
| `rp-b-07` | B | unchecked | not judged | | | | | | |
| `rp-b-08` | B | imprecise | 37 of 40 | 3 | 0 | 0 | 3.05 | 7.14 | 3.305 |
| `rp-b-09` | B | correct | 32 of 33 | 1 | 0 | 0 | 1.05 | 6.81 | 0.885 |
| `rp-b-10` | B | correct | 20 of 20 | 0 | 0 | 0 | 2.28 | 6.40 | 2.41 |
| `rp-b-12` | B | correct | 39 of 39 | 0 | 0 | 0 | 0.47 | 1.56 | 0.823 |
| `rp-b-14` | B | correct | 33 of 33 | 0 | 0 | 0 | 2.74 | 10.51 | 2.747 |
| `rp-b-15` | B | imprecise | 22 of 31 | 3 | 0 | 6 | 3.61 | 24.68 | 1.66 |
| `rp-b-16` | B | correct | 43 of 43 | 0 | 0 | 0 | 1.72 | 5.42 | 1.651 |
| `rp-b-17` | B | correct | 20 of 20 | 0 | 0 | 0 | 1.86 | 4.21 | 1.808 |
| `rp-b-20` | B | unchecked | not judged | | | | | | |
| `rp-b-22` | B | correct | 58 of 58 | 0 | 0 | 0 | 0.95 | 4.68 | 1.043 |

The 11 findings the check finds **misplaced**, the right star placed between one and two tolerances off [measured]: the 5 of the run before (`rp-b-06` 1, `rp-b-08` 3, `rp-b-09` 1, below), and in `rp-b-05` `gaia-dr3-5899408305748518528` (6.23 px against a 4.49 px tolerance), `gaia-dr3-5899234960867291776` (5.78 against 4.04) and `gaia-dr3-5877059048308526720` (4.72 against 4.00); in `rp-b-15` `hip-73273` (8.96 against 6.65), `gaia-dr3-5926920079553285760` (7.07 against 6.65) and `gaia-dr3-5935306123457567616` (12.29 against 6.66).

The 7 findings under which the check finds **no star** within tolerance [measured]: in `rp-b-05` `gaia-dr3-5888394463447019392` (9.26 px against 5.19); in `rp-b-15` `gaia-dr3-5909069886210174080` (15.04 against 6.66), `gaia-dr3-5922299347569528832` (24.68 against 6.66), `gaia-dr3-5912398348432135552` (17.33 against 6.66), `gaia-dr3-6001701610563428224` (19.36 against 6.57), `hip-83081` (14.25 against 6.66) and `gaia-dr3-5935906628641616128` (22.11 against 6.62). AUDIT's verdict on blind-sweep-one reads these against both fits: in `rp-b-15`'s top band, which holds all six, the detections the product did not name lie within 4 px of a tile star 41 of 44, 30 of 33 and 32 of 35 times under the product's fit and 4, 8 and 1 times under the check's, so the check's fit is the one off there; the name in `rp-b-05` is the only star brighter than V 6.7 within 15 px under either fit, while one faint-star test in its cell favours the check [verified: AUDIT's verdict, its own measure; not measured again here].

## Outcomes on main on 27 November (run `submission-count-f783fdc9a`)

Run `submission-count-f783fdc9a`, kept under `.cache/solver-bench/real-photos/submission-count-f783fdc9a/`: main at commit `f783fdc9a` on 2026-11-27, all 60 photos of `corpus.json` through the upload path with one worker, every claim judged against the check's records of run `realsky2-full`. Every record names that commit, the run started with no uncommitted changes, and the product's optional astrometry.net stage was off (`ALBEDIAN_ASTROMETRY_NET` unset) [measured]. The command is the one in the next section with this label; only the upload and score phases ran.

| Tier | Photos | Solved by the check | Our statuses | Correct | Imprecise | Wrong | False solves | Unchecked | Stopped at the bound | Median s | Worst s |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 13 | 8 | calibrated 1, predicted_only 2, unresolved 10 | 1 | 0 | 0 | 0 | 0 | 0 | 26.4 | 34.0 |
| B | 22 | 19 | calibrated 11, predicted_only 3, unresolved 8 | 9 | 1 | 0 | 0 | 1 | 0 | 11.2 | 35.2 |
| C | 14 | 0 | predicted_only 11, unresolved 3 | 0 | 0 | 0 | 0 | 0 | 0 | 10.3 | 30.2 |
| D | 11 | 0 | predicted_only 6, unresolved 5 | 0 | 0 | 0 | 0 | 0 | 0 | 9.3 | 33.7 |
| all | 60 | 27 | calibrated 12, predicted_only 22, unresolved 26 | 10 | 1 | 0 | 0 | 1 | 0 | 12.0 | 35.2 |

The solver changes since run `submission-count-5653cb0ee` are matched-residual-one (`b16bdc05f`), which names a phone solution's detection only where its star lies within the inlier gate under the reported WCS made again without it, and frame-once-1, which makes a solve's per-frame work once. The same 12 photos calibrate. Compared name by name, 12 names came off, none was added and no verdict changed: 9 confirmed (one each in `rp-b-01`, `rp-b-06`, `rp-b-14` and `rp-b-16`, two in `rp-b-08`, three in `rp-b-10`), the misplaced `hip-85792` in `rp-b-08` and `hip-87261` in `rp-b-22`, and the finding in `rp-b-14` that named a star that is not there. Seconds are the solve call's, at a one-minute load of 5.2 to 60.0, so they are not evidence of speed [measured].

| Photo | Tier | Judged | Findings confirmed | Misplaced | Wrong star | No star | Median offset px | Worst offset px | Check residual px |
|---|---|---|---|---|---|---|---|---|---|
| `rp-a-10` | A | correct | 19 of 19 | 0 | 0 | 0 | 0.81 | 2.58 | 0.825 |
| `rp-b-01` | B | correct | 42 of 42 | 0 | 0 | 0 | 2.25 | 3.14 | 1.876 |
| `rp-b-02` | B | correct | 46 of 46 | 0 | 0 | 0 | 2.46 | 6.00 | 2.286 |
| `rp-b-06` | B | correct | 19 of 20 | 1 | 0 | 0 | 3.00 | 8.25 | 2.294 |
| `rp-b-07` | B | unchecked | not judged | | | | | | |
| `rp-b-08` | B | imprecise | 37 of 40 | 3 | 0 | 0 | 3.05 | 7.14 | 3.305 |
| `rp-b-09` | B | correct | 32 of 33 | 1 | 0 | 0 | 1.05 | 6.81 | 0.885 |
| `rp-b-10` | B | correct | 20 of 20 | 0 | 0 | 0 | 2.28 | 6.40 | 2.41 |
| `rp-b-12` | B | correct | 39 of 39 | 0 | 0 | 0 | 0.47 | 1.56 | 0.823 |
| `rp-b-14` | B | correct | 33 of 33 | 0 | 0 | 0 | 2.74 | 10.51 | 2.747 |
| `rp-b-16` | B | correct | 43 of 43 | 0 | 0 | 0 | 1.72 | 5.42 | 1.651 |
| `rp-b-22` | B | correct | 58 of 58 | 0 | 0 | 0 | 0.95 | 4.68 | 1.043 |

`rp-b-08` is imprecise, not correct: its median offset from the check is 3.05 px against the 3 px line (2.99 px in the run before), while the check's own median residual on that photo is 3.305 px [measured].

The 5 findings the check does not confirm, all **misplaced**, the right star placed between one and two tolerances off [measured]: `gaia-dr3-1487434040320076800` in `rp-b-06` (8.25 px against a 6.39 px tolerance); `hip-61932`, `hip-61084` and `hip-59747` in `rp-b-08` (7.14 px against 6.46, 7.09 against 6.54 and 6.81 against 6.31); `gaia-dr3-5926920079553285760` in `rp-b-09` (6.81 against 6.53).

## Outcomes on main on 27 November before matched-residual-one (run `submission-count-5653cb0ee`)

Run `submission-count-5653cb0ee`, kept under `.cache/solver-bench/real-photos/submission-count-5653cb0ee/`: main at commit `5653cb0ee` on 2026-11-27, all 60 photos of `corpus.json` through the upload path with one worker, every claim judged against the check's records of run `realsky2-full`. Every record and the summary name that commit, with no uncommitted changes, and the product's optional astrometry.net stage was off (`ALBEDIAN_ASTROMETRY_NET` unset) [measured]. Only the upload and score phases ran, so neither diagnostic was made:

```
uv run python -m research.benchmarks.real_photos measure --label submission-count-5653cb0ee --workers 1 --oracle-label realsky2-full --phases upload,score
```

| Tier | Photos | Solved by the check | Our statuses | Correct | Imprecise | Wrong | False solves | Unchecked | Stopped at the bound | Median s | Worst s |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 13 | 8 | calibrated 1, predicted_only 2, unresolved 10 | 1 | 0 | 0 | 0 | 0 | 0 | 20.4 | 72.3 |
| B | 22 | 19 | calibrated 11, predicted_only 3, unresolved 8 | 10 | 0 | 0 | 0 | 1 | 0 | 11.7 | 54.2 |
| C | 14 | 0 | predicted_only 11, unresolved 3 | 0 | 0 | 0 | 0 | 0 | 0 | 20.8 | 65.3 |
| D | 11 | 0 | predicted_only 6, unresolved 5 | 0 | 0 | 0 | 0 | 0 | 0 | 13.4 | 69.4 |
| all | 60 | 27 | calibrated 12, predicted_only 22, unresolved 26 | 11 | 0 | 0 | 0 | 1 | 0 | 18.7 | 72.3 |

On 19 November two photos calibrated, `rp-a-10` and `rp-b-01` (run `si-search2-all60`, [PHONE_PHOTO_BENCHMARK.md](PHONE_PHOTO_BENCHMARK.md)). The last solver change before this run is association-grow-one (`2d3054f5d`): when the phone solver's first look at a search's candidate does not pass the held-out gate, it grows the first association and looks once more, and takes that look only when it passes; the gate's bounds are unchanged. Seconds are the solve call's, at a one-minute load of 11.7 to 62.8, so they are not evidence of speed [measured].

| Photo | Tier | Judged | Findings confirmed | Misplaced | Wrong star | No star | Median offset px | Worst offset px | Check residual px |
|---|---|---|---|---|---|---|---|---|---|
| `rp-a-10` | A | correct | 19 of 19 | 0 | 0 | 0 | 0.81 | 2.58 | 0.825 |
| `rp-b-01` | B | correct | 43 of 43 | 0 | 0 | 0 | 2.22 | 3.14 | 1.876 |
| `rp-b-02` | B | correct | 46 of 46 | 0 | 0 | 0 | 2.46 | 6.00 | 2.286 |
| `rp-b-06` | B | correct | 20 of 21 | 1 | 0 | 0 | 3.00 | 8.25 | 2.294 |
| `rp-b-07` | B | unchecked | not judged | | | | | | |
| `rp-b-08` | B | correct | 39 of 43 | 4 | 0 | 0 | 2.99 | 7.21 | 3.305 |
| `rp-b-09` | B | correct | 32 of 33 | 1 | 0 | 0 | 1.05 | 6.81 | 0.885 |
| `rp-b-10` | B | correct | 23 of 23 | 0 | 0 | 0 | 2.40 | 6.40 | 2.41 |
| `rp-b-12` | B | correct | 39 of 39 | 0 | 0 | 0 | 0.47 | 1.56 | 0.823 |
| `rp-b-14` | B | correct | 34 of 35 | 0 | 0 | 1 | 2.84 | 33.87 | 2.747 |
| `rp-b-16` | B | correct | 44 of 44 | 0 | 0 | 0 | 1.73 | 5.42 | 1.651 |
| `rp-b-22` | B | correct | 58 of 59 | 1 | 0 | 0 | 0.95 | 7.61 | 1.043 |

The 8 findings the check does not confirm [measured]:

- **Misplaced**, the right star placed between one and two tolerances off: `gaia-dr3-1487434040320076800` in `rp-b-06` (8.25 px against a 6.39 px tolerance); `hip-61932`, `hip-61084`, `hip-59747` and `hip-85792` in `rp-b-08` (7.14 px against 6.46, 7.09 against 6.54, 6.81 against 6.31 and 7.21 against 6.24); `gaia-dr3-5926920079553285760` in `rp-b-09` (6.81 against 6.53); `hip-87261` in `rp-b-22` (7.61 against 4.83).
- **No star**: `gaia-dr3-574112955678493824` in `rp-b-14`, 33.87 px from its detection against a 16.69 px tolerance, with no other catalog star within 77.0 px. Why the product matched that detection to that star is [open].

## Outcomes on main on 11 November (run `realsky2-main`)

Run `realsky2-main`, kept under `.cache/solver-bench/real-photos/realsky2-main/`: main as it was on 2026-11-11, all 60 photos through the upload path with one worker, both diagnostics, every claim judged against the check's records of run `realsky2-full`. Every upload and diagnostics record and the summary name commit `e65dc9ca`, with no uncommitted changes [measured]. "Before" is run `realsky2-full`, which measured the branch's earlier base (commit `dcdbd65d` with the corpus on top), before main's solver changes; it is given in brackets where it differs.

| Tier | Photos | Solved by the check | Our statuses | Correct | Imprecise | Wrong | False solves | Unchecked | Stopped at the 180 s bound | Median s | Worst s |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 13 | 8 | unresolved 11, predicted_only 2 | 0 | 0 | 0 | 0 | 0 | 0 (before 7) | 20.5 (186.4) | 84.0 (212.8) |
| B | 22 | 19 | calibrated 1, unresolved 14, predicted_only 7 | 0 | 1 | 0 | 0 | 0 | 1 (9) | 21.6 (130.1) | 196.4 |
| C | 14 | 0 | unresolved 6, predicted_only 8 | 0 | 0 | 0 | 0 | 0 | 0 (3) | 13.0 (46.5) | 89.5 (184.5) |
| D | 11 | 0 | unresolved 5, predicted_only 6 | 0 | 0 | 0 | 0 | 0 | 0 (3) | 16.0 (35.7) | 59.5 (191.0) |
| all | 60 | 27 | calibrated 1, unresolved 36, predicted_only 23 | 0 | 1 | 0 | 0 | 0 | 1 (22) | 17.7 (105.0) | 196.4 (212.8) |

`predicted_only` is a solve that found nothing on a photo with a recorded time and place, to which the predicted sky was added; it is not a claim. Seconds are the solve call's, upload excluded. The statuses and the claims are the same in both runs; main ends its searches far sooner. The check solved its photos with `ds4-w25-120` 20 times, `ds4-hint35` 4 times and `ds2-w10-120` 3 times (tier A: 6, 1, 1; tier B: 14, 3, 2) [measured].

**No claim is wrong or a false solve as a whole** [measured]. **Unsolved on real data**: one claim in 60 photos, and it is imprecise and holds two false findings.

| `rp-b-06` finding | Offset from the check's place for the named star | Tolerance | Nearest other catalog star | Verdict |
|---|---|---|---|---|
| 14 findings | within tolerance | | | confirmed |
| `gaia-dr3-1201067439457715072` | 7.25 px | 6.43 px | 29.93 px | misplaced |
| `hip-84345` | 9.31 px | 6.52 px | 2.86 px | **wrong star** |
| `hip-86032` | 17.82 px | 6.52 px | 17.13 px | **no star** |

`rp-b-06` (iPhone 11, tier B) is the first calibrated solution of a real photo through the upload path; its median offset of 3.99 px makes it `imprecise`, not `correct`, and the check's own residual on it is 2.29 px [measured, identical in both runs]. The product's own quality reports a held-out median residual of 3.48 px over all 19 held-out pairs, while its gate took the median of the 11 inliers only [code: `evaluate_coincidence_gate` keeps residuals within the inlier gate].

## Diagnostic 1: the GPS time stamp (not the product path)

Nine corpus files carry a GPS time stamp and a place but no UTC offset tag, so the upload path gives them no capture time. Run `realsky2-main`; the statuses, inliers and verdicts are the same in `realsky2-full`, the seconds differ (before in brackets).

| Photo | Tier | Upload path | With the GPS time | Held-out inliers | Judged | Seconds |
|---|---|---|---|---|---|---|
| `rp-a-02` | A | unresolved | calibrated | 12 of 17 | unchecked | 29.7 (17.2) |
| `rp-b-01` | B | unresolved | calibrated | 40 of 41 | **correct**: 46 of 46 findings confirmed, median 2.21 px, worst 3.14 px | 16.9 (17.2) |
| `rp-b-02` | B | unresolved | unresolved | 0 of 2 | no claim | 18.4 (16.2) |
| `rp-b-04` | B | unresolved | unresolved | 0 of 0 | no claim | 12.3 (10.7) |
| `rp-b-14` | B | unresolved | unresolved | 0 of 0 | no claim | 56.7 (45.5) |
| `rp-b-16` | B | unresolved | unresolved | 0 of 0 | no claim | 20.7 (19.5) |
| `rp-c-11` | C | unresolved | unresolved | 0 of 0 | no claim | 15.2 (8.9) |
| `rp-c-13` | C | unresolved | unresolved | 0 of 0 | no claim | 12.4 (10.0) |
| `rp-c-14` | C | unresolved | unresolved | 0 of 0 | no claim | 9.7 (12.0) |

[measured] Reading the stamp turns `rp-b-01` into a solve the independent check confirms finding by finding, with no wrong star and no missing one: the only `correct` solution of a real photo measured so far, and it is off the product path. `rp-a-02` also calibrates, on a 15 mm full-frame field the check cannot solve, so it stays unchecked.

## Diagnostic 2: the ranked pool and the field (not the product path)

For the 27 photos the check solved; the 23 whose check residual is at most 3 px are summarised, every row is in each run's `summary.md`. Every figure below is the same in both runs [measured]:

- **The pool is mostly stars.** Of the 65 detections the search uses, a median of 55 lie on a catalog star to V 8 (from 2 to 65; at least 50 on 15 photos). Over all detections the share on a star is 5.4% at the median, 5.2 times what chance gives. Four photos have fewer than 33 of 65 on a star: `rp-a-05` (17), `rp-b-13` (2), `rp-b-14` (32), `rp-b-18` (28).
- **The brightest stars are missing.** Of the five brightest catalog stars in each frame (115 in all), 46 rank in the top 65, 8 rank 66 to 85, 33 are detected but left out of the pool, and 28 are not detected at all. On 10 of the 23 photos none of the five brightest is in the top 65: `rp-a-04`, `rp-a-05`, `rp-a-06`, `rp-a-07`, `rp-b-04`, `rp-b-09`, `rp-b-10`, `rp-b-14`, `rp-b-15`, `rp-b-18`. On `rp-b-01` they rank 63 to 85, as the survey found.
- **The field from the 35 mm tag** is within 5% of the check's on 15 of the 25 tagged photos and off by more than 10% on 6, all crops or zooms: `rp-a-13` (+48.5%), `rp-b-05` (+61.6%), `rp-b-11` (+21.3%), `rp-b-13` (+156.8%), `rp-b-15` (+10.3%), `rp-b-17` (-29.9%). The eight generic fields come within 2% of the check's on 4 photos; five fields are under 60 deg, below the smallest generic one (82 deg).

## What stops real photos, ranked

Each line names the number behind it, from run `realsky2-main` [measured] (run `realsky2-full` in brackets where it differs; item 3 from run `combined2`), and the photos it applies to.

1. **No time and place on the upload path.** Of the 27 photos the check solved, only 9 reach the phone solver with both (11 have no capture time, 13 no place); the other 18 get the blind search, whose catalog was then Orion and Taurus plus the brightest stars [code: `solve_phone_photo` at that run's commit; since solve-search-2 on 19 November it is the 400 brightest tile stars to V 5.5 over the whole sky, `BLIND_CATALOG_STARS` and `BLIND_CATALOG_V`, as PHONE_PHOTO_BENCHMARK.md says]. Reading the GPS stamp gives one more photo a correct solve (`rp-b-01`) and one an unchecked one (`rp-a-02`) out of the nine it applies to.
2. **With time and place, the search still finds nothing** on 8 of those 9 (`rp-a-06`, `rp-a-07`, `rp-b-05`, `rp-b-08`, `rp-b-09`, `rp-b-10`, `rp-b-13`, `rp-b-22`); `rp-b-06` calibrates, imprecisely and with two false findings. Seven of the eight have none of their five brightest stars in the search pool (`rp-a-06`, `rp-a-07`, `rp-b-09`, `rp-b-10`) or a field the tag misstates by over 8% (`rp-b-05`, `rp-b-13`, `rp-b-22`).
3. **The brightest stars are left out of the pool**: in run `combined2` (main at `d693352b8`) [measured], on 1 of the 23 reliably checked photos (`rp-b-04`) none of the five brightest ranks in the top 65; of the 115 such stars, 84 rank in the top 65, 1 ranks 66 to 85, 20 are detected and left out of the pool and 10 are not detected, so 30 are lost. In run `realsky2-main` it was 10 of 23 photos, and 61 of 115 stars lost (28 undetected, 33 detected and left out). The plateau source and the flat tie break are what moved these numbers.
4. **The detection flood**: on 43 of 60 photos the job counts over 20,000 detections (up to 164,818). On main only 1 of the 60 jobs stops at the 180 s bound, `rp-b-14` (before: 22, 11 of them on photos the check solved), so the bound no longer explains the failures.
5. **A field the tag misstates**: off by over 10% on 6 of 25 tagged photos (crops and zooms, listed above); the generic list fits only 4 of 27.
6. **False findings in the one claim**: `rp-b-06` names a wrong star (`hip-84345`) and a star that is not there (`hip-86032`), places a third badly, and puts stars 3.99 px from the check at the median, over the 3 px bound.

## Privacy

Records, this page and the reports hold booleans and labels about a photo's time and place, never the values: no coordinate and no capture time of any photo [tested on made-up files and, in the end-to-end test, against the corpus file's own values]. A product warning that held a capture value would be replaced by a note; in runs `realsky2-full` and `realsky2-main` none did [measured]. The check's records keep the sky position of each field's centre under the cache only, never in git.

## Limits and open questions

- Run `rev47` shows the solve chain at revision 47 on branch `kiro/sci-47` at `cb36a1aca` (on 3 December, before it lands on main; the branch tip `0259d7e74` adds two test updates; the auditor passed the unit, verdict `sci-47`); run `search-b` shows the solve chain at revision 46 on branch `kiro/sci-search` at `cad90ed96` (on 2 December, before it lands on main); run `combined2` shows main as it was on 2 December, after the plateau source, the flat tie break and restore revision 25; run `submission-count-principal-point-again` shows it on 29 November, after principal-point-second-fit-one (solve revision 37; revisions 39 and 40 since, measured only by AUDIT's status run, in the headline); run `submission-count-blind-sweep` shows it on 28 November, after blind-sweep-one; runs `submission-count-f783fdc9a` and `submission-count-5653cb0ee` show it on 2026-11-27, after and before matched-residual-one; and run `realsky2-main` as it was on 2026-11-11; "What stops real photos, ranked" is from the earlier run except its item 3, which run `combined2` measured again. Each later solver change should be measured with the commands above, and its records will name its commit [open].
- The check's records were made in run `realsky2-full`, before records named a commit; that run's code is the branch's first version, whose three modules' SHA-256 values its report gives.
- No ground truth beyond the check: the judged claims are judged by one solver, and 33 of 60 photos have no check at all (5 of them calibrate, unchecked), and the disputes on `rp-a-05` and `rp-a-12` have no third solver [open].
- The check's attempt set and 60 s bound are [proposed]; a wider set might solve the five ultra-wide frames.
- Under heavy load the check's wall-clock bound and the job's 180 s bound do less work; which photos stop at a bound may differ on a quiet machine [inference].

