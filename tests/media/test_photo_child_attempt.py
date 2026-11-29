"""photo-child-attempt-one [decided 2026-11-29 18:04 by the lead]: the photo's child never ends without an attempt
record that says why, as the clip's child keeps one since noise-below-black-one: whatever else stops a still's
restoration, a record the contract refuses among them, ends as a failed attempt with the internal error's sentence;
once the variant is being published it names its attempt as ready, and the error is the runner's.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from photo_frames import star_field
from services.contracts import media as contracts
from services.media import decode, jobs as media_jobs, photo, variants

from test_jobs import JOB_ID, no_progress, stored_still

# Reading the PNGs back starts ffmpeg: each test has its own bound (child_bounds.py)
from child_bounds import bounded  # noqa: E402,F401


def scene_store(tmp_path: Path) -> tuple[str, str, str, str]:
    return stored_still(tmp_path, star_field(11, size=128, count=6, noise_sigma=0.0015, peaks=(0.01, 0.2)).codes)


def kept_failed(folder: str, out: dict) -> dict:
    assert out["status"] == "failed" and out["failureReason"] == decode.INTERNAL_ERROR, out
    kept = json.loads((Path(folder) / "attempts" / f"{out['attemptId']}.json").read_text())
    contracts.ProcessingAttempt.model_validate(kept)
    assert kept["status"] == "failed" and kept["failureReason"] == decode.INTERNAL_ERROR and kept["jobId"] == JOB_ID
    assert not (Path(folder) / "variants").exists()
    return kept


@pytest.mark.parametrize("error", [ValueError("a value no step names"), MemoryError(), RuntimeError("stopped")])
def test_a_still_whose_restore_stops_on_an_error_no_step_names_keeps_a_failed_attempt(tmp_path, monkeypatch,
                                                                                       error: BaseException) -> None:
    root, folder, original, sha = scene_store(tmp_path)

    def stops(*args, **kwargs):
        raise error

    monkeypatch.setattr(photo, "restore_still", stops)
    out = media_jobs.restoration_in_child(root, folder, original, sha, JOB_ID, {"kind": "restoration"}, None, no_progress)
    kept_failed(folder, out)


def test_a_still_whose_decode_stops_on_an_error_no_step_names_keeps_a_failed_attempt(tmp_path, monkeypatch) -> None:
    root, folder, original, sha = scene_store(tmp_path)

    def stops(*args, **kwargs):
        raise OSError("the decoder's pipe closed")

    monkeypatch.setattr(decode, "decode_still", stops)
    out = media_jobs.restoration_in_child(root, folder, original, sha, JOB_ID, {"kind": "restoration"}, None, no_progress)
    kept_failed(folder, out)


def test_a_still_whose_original_is_gone_keeps_a_failed_attempt(tmp_path) -> None:
    # The first read of the original, its hash, sits inside the catch-all too (AUDIT's verdict on this unit: with that
    # check moved back before it, a gone original left the child with no attempt and every other test passed)
    root, folder, original, sha = scene_store(tmp_path)
    Path(original).unlink()
    out = media_jobs.restoration_in_child(root, folder, original, sha, JOB_ID, {"kind": "restoration"}, None, no_progress)
    kept_failed(folder, out)


def test_a_still_whose_record_the_contract_refuses_keeps_a_failed_attempt(tmp_path, monkeypatch) -> None:
    # A measured record the contract refuses stops the attempt's own validation: the child still keeps one, failed
    root, folder, original, sha = scene_store(tmp_path)
    restore = photo.restore_still

    def refused_record(still, ev=None, **kwargs):
        result = restore(still, ev, **kwargs)
        return result.__class__(**{**result.__dict__, "measured": {**result.measured, "notes": ["no such note"]}})

    monkeypatch.setattr(photo, "restore_still", refused_record)
    out = media_jobs.restoration_in_child(root, folder, original, sha, JOB_ID, {"kind": "restoration"}, None, no_progress)
    kept_failed(folder, out)


def test_an_error_once_the_variant_is_being_published_is_the_runners(tmp_path, monkeypatch) -> None:
    # The variant names its attempt as ready: a failed attempt kept after it would contradict it, so the error goes on
    root, folder, original, sha = scene_store(tmp_path)

    def stops(*args, **kwargs):
        raise OSError("the disk is full")

    monkeypatch.setattr(variants, "publish_variant", stops)
    with pytest.raises(OSError, match="the disk is full"):
        media_jobs.restoration_in_child(root, folder, original, sha, JOB_ID, {"kind": "restoration"}, None, no_progress)
    assert not (Path(folder) / "attempts").exists() or not any(
        json.loads(p.read_text())["status"] == "failed" for p in (Path(folder) / "attempts").glob("*.json"))
