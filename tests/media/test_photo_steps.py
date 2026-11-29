"""photo-steps-one [decided 2026-11-28 04:49 and 05:12 by the lead]: a still's restoration reports each step it runs
into the job's record as that step ends, under the record's names (Opened, Measured, Restoring, Encoding, Saving,
Checking: the stages decode, measure, restore, encode, write and verify), real ends only, and only the steps a still
runs. A minute under one still word read as stuck (EXPORT's second walk): the job marked measure, restore and encode
all at once when the restoration returned. Checking is the gate on the encoded file read back (and, for a still with
bars, the stored file holding the picture it gated), so it ends with the restoration's last verdict.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from photo_frames import star_field
from services.media import encode, gate, jobs as media_jobs, photo, spatial

from test_jobs import JOB_ID, stored_still
from test_photo import still_of

# Reading the PNGs back starts ffmpeg: each test has its own bound (child_bounds.py)
from child_bounds import bounded  # noqa: E402,F401


def marked(monkeypatch, events: list) -> None:
    """Marks in `events` as the restoration's own work starts or returns, beside the steps it reports."""

    def around(module, name: str, tag: str):
        real = getattr(module, name)

        def wrapped(*args, **kwargs):
            events.append(("call", tag))
            out = real(*args, **kwargs)
            events.append(("returned", tag))
            return out

        monkeypatch.setattr(module, name, wrapped)

    around(spatial, "edge_avoiding", "spatial")
    around(gate, "dissolve", "dissolve")
    around(encode, "write_still", "write_still")
    around(encode, "read_still", "read_still")
    around(photo, "check_full", "check_full")


def recorder(events: list):
    def progress(stage: str, unit: str, done: int, total) -> None:
        events.append(("progress", stage, unit, done, total))
    return progress


def ends(events: list) -> list[str]:
    return [e[1] for e in events if e[0] == "progress" and e[4] is not None and e[3] == e[4]]


def at(events: list, event: tuple) -> int:
    return events.index(event)


def end(events: list, stage: str) -> int:
    return next(i for i, e in enumerate(events) if e[0] == "progress" and e[1] == stage and e[3] == e[4])


def test_a_still_sends_each_step_it_runs_as_that_step_ends(tmp_path, monkeypatch) -> None:
    events: list = []
    marked(monkeypatch, events)
    scene = star_field(11, size=192, count=10, noise_sigma=0.0015, peaks=(0.01, 0.2))
    result = photo.restore_still(still_of(scene.codes, tmp_path), progress=recorder(events))
    assert result.status == "ready", result.gate
    assert ends(events) == ["measure", "restore", "encode", "verify"]
    assert all(e[2] == "frames" and e[4] == 1 for e in events if e[0] == "progress")
    assert end(events, "measure") < at(events, ("call", "spatial"))
    assert at(events, ("returned", "dissolve")) < end(events, "restore") < at(events, ("call", "write_still"))
    assert at(events, ("returned", "read_still")) < end(events, "encode") < at(events, ("call", "check_full"))
    assert max(i for i, e in enumerate(events) if e == ("returned", "check_full")) < end(events, "verify")


def test_a_still_restored_again_without_grain_sends_no_step_twice_and_checks_to_its_last_verdict(tmp_path,
                                                                                                   monkeypatch) -> None:
    # The gate refuses the restoration that keeps some grain, so the still restores once more without it: each step
    # ends once, as the first attempt ends it, and Checking only with the last verdict
    events: list = []
    marked(monkeypatch, events)
    check, verdicts = photo.check_full, []

    def refuse_the_first(context, stored):
        verdict = check(context, stored)
        if not verdicts:
            verdict = photo.Verdict({**verdict.gate, "passed": False}, verdict.unconfirmed)
        verdicts.append(verdict)
        return verdict

    monkeypatch.setattr(photo, "check_full", refuse_the_first)
    scene = star_field(11, size=192, count=10, noise_sigma=0.0015, peaks=(0.01, 0.2))
    photo.restore_still(still_of(scene.codes, tmp_path), progress=recorder(events))
    assert len(verdicts) == 2, "restored twice"
    assert ends(events) == ["measure", "restore", "encode", "verify"]
    assert end(events, "encode") < len(events) - 1 - events[::-1].index(("call", "spatial")), "the redo after Encoding"
    assert end(events, "verify") == len(events) - 1


def test_a_still_with_bars_checks_until_its_stored_file_holds_the_picture_it_gated(tmp_path, monkeypatch) -> None:
    events: list = []
    marked(monkeypatch, events)
    scene = star_field(11, size=192, count=10, noise_sigma=0.0015, peaks=(0.01, 0.2))
    codes = np.asarray(scene.codes).copy()
    codes[:12], codes[-12:] = 0, 0
    result = photo.restore_still(still_of(codes, tmp_path), progress=recorder(events))
    assert result.bars, "the still is read inside its bars"
    assert ends(events) == ["measure", "restore", "encode", "verify"]
    last_read = len(events) - 1 - events[::-1].index(("returned", "read_still"))
    assert last_read < end(events, "verify")


def test_a_still_whose_noise_is_not_measured_sends_its_steps_too(tmp_path, monkeypatch) -> None:
    # The not-measured path runs no denoise: Measured still ends before the lift and the passes do
    from services.media import noise

    monkeypatch.setattr(noise, "measure_noise", lambda *args, **kwargs: noise.NoiseMeasurement("too_few_flat_blocks"))
    events: list = []
    marked(monkeypatch, events)
    scene = star_field(11, size=160, count=8, noise_sigma=0.0015, peaks=(0.01, 0.2))
    result = photo.restore_still(still_of(scene.codes, tmp_path), progress=recorder(events))
    assert result.measured.get("noiseNotMeasured") == "too_few_flat_blocks"
    assert ("call", "spatial") not in events
    assert ends(events) == ["measure", "restore", "encode", "verify"]
    assert end(events, "measure") < at(events, ("call", "dissolve"))


def test_a_still_with_no_progress_asked_restores_as_before(tmp_path) -> None:
    scene = star_field(11, size=160, count=8, noise_sigma=0.0015, peaks=(0.01, 0.2))
    assert photo.restore_still(still_of(scene.codes, tmp_path)).status == "ready"


@pytest.mark.parametrize("rejected", [False, True])
def test_the_job_sends_a_stills_steps_in_the_order_they_end_once_each(tmp_path, monkeypatch, rejected: bool) -> None:
    scene = star_field(11, size=192, count=10, noise_sigma=0.0015, peaks=(0.01, 0.2))
    root, folder, original, sha = stored_still(tmp_path, scene.codes)
    if rejected:
        # A star the restore made and no pass to dissolve it, as test_jobs' rejected attempt
        restore, smooth = photo.restore_still, gate.smooth_first_scale

        def with_a_bump(working, kept):
            out = smooth(working, kept)
            yy, xx = np.mgrid[0:out.shape[0], 0:out.shape[1]].astype(np.float64)
            return out + (0.004 * np.exp(-((xx - 40.5) ** 2 + (yy - 40.5) ** 2) / (2 * 1.3**2)))[..., None]

        monkeypatch.setattr(gate, "smooth_first_scale", with_a_bump)
        monkeypatch.setattr(photo, "restore_still",
                            lambda still, ev=None, **kwargs: restore(still, ev, max_passes=0, **kwargs))
    events: list = []
    out = media_jobs.restoration_in_child(root, folder, original, sha, JOB_ID, {"kind": "restoration"}, None,
                                          recorder(events))
    assert out["status"] == ("rejected" if rejected else "ready"), out
    sent = [(e[1], e[3], e[4]) for e in events]
    finished = [stage for stage, done, total in sent if total is not None and done == total]
    assert finished == (["decode", "measure", "restore", "encode", "verify"] + ([] if rejected else ["write"]))
    assert len(finished) == len(set(finished)), sent
    kept = json.loads((Path(folder) / "attempts" / f"{out['attemptId']}.json").read_text())
    assert kept["status"] == out["status"]
