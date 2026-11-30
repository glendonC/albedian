"""playback-copy-shown-one (break B1, FIELD's walk of real clips on 30 Nov): a restored clip's playback copy keeps every
frame time of the lossless file it copies, and its gate refuses one that does not. Two real clips of uneven frame gaps
in 1/600 s (a gap of 21 ticks here and there among 20s) were never shown: the copy's encoder counted in one over the
frame rate ffmpeg guessed (359/12 and 120 a second), so a time that base could not hold moved by a tick, and the
gate, whose PSNR ffmpeg pairs by time, compared frames that were not each other's: one clip refused at every
quality, the other failed on a count. Every clip here is synthetic, stored as the restore stores it."""

from __future__ import annotations

import time
from fractions import Fraction
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from hypothesis import HealthCheck, example, given, settings
from hypothesis import strategies as st

from services.api import create_app
from services.contracts import media as contracts
from services.ingest import router as ingest_router
from services.ingest.store import IngestStore
from services.media import clip_io
from services.media import jobs as media_jobs

W, H = 96, 64
TICK = Fraction(1, 600)
POLL_S = 0.1
JOB_BOUND_S = 240.0
# The gaps two real clips held, in 1/600 s: 20 for 30 a second, and 15, 21, 25 and 40 between
GAPS = (15, 20, 21, 25, 40)


def times_of(gaps: list[int]) -> list[int]:
    times = [0]
    for gap in gaps:
        times.append(times[-1] + gap)
    return times


def every(n: int, k: int) -> list[int]:
    """n gaps of 20 ticks with one of 21 at every k-th: the pattern for which ffmpeg guesses 179/6 (k 8) or 359/12 (k
    24) frames a second, as it did for one of the real clips."""
    return [21 if i % k == k - 1 else 20 for i in range(n)]


def store_clip(path: Path, times: list[int], seed: int, container: str = "mov", crf: int = 0) -> Path:
    """A dark sky of fresh grain on every frame at `times` in 1/600 s, written by the restore's own encoder: lossless
    (crf 0) as the restore stores a clip, or lossy as a camera writes one."""
    rng = np.random.default_rng(seed)
    video = clip_io.VideoFormat(W, H, "yuv420p")
    with clip_io.ClipEncoder(path, video, time_base=TICK, frame_times=times, container=container, crf=crf,
                             last_duration=20) as encoder:
        for _ in times:
            luma = np.clip(np.rint(24 + rng.normal(0, 3, (H, W))), 16, 235).astype(np.uint8)
            chroma = np.full((H // 2, W // 2), 128, np.uint8)
            encoder.write((luma, chroma, chroma.copy()))
        encoder.finish()
    return path


def seconds(path: Path) -> list[Fraction]:
    base, times = clip_io.packet_times(path, "v:0", written_here=True)
    return [t * base for t in times]


@settings(max_examples=12, deadline=None, suppress_health_check=[HealthCheck.too_slow, HealthCheck.function_scoped_fixture])
@given(gaps=st.lists(st.sampled_from(GAPS), min_size=6, max_size=40), seed=st.integers(0, 2**16))
@example(gaps=every(59, 8), seed=1)
@example(gaps=every(89, 24), seed=2)
def test_a_playback_copy_keeps_every_frame_time_of_a_clip_of_uneven_gaps_and_passes_its_gate(tmp_path_factory, gaps, seed) -> None:
    work = tmp_path_factory.mktemp("times")
    stored = store_clip(work / "stored.mov", times_of(gaps), seed)
    copy = clip_io.make_playback_copy(stored, work / "c.encoded", work / "c.mp4", clip_io.probe_clip(stored), None,
                                      threads=1, min_psnr_db=contracts.PLAYBACK_COPY_MIN_PSNR_DB)
    assert copy is not None and not (work / "c.encoded").exists()
    assert seconds(copy.path) == seconds(stored)
    assert copy.min_psnr_db >= contracts.PLAYBACK_COPY_MIN_PSNR_DB


def test_a_copy_whose_frame_times_moved_is_the_gates_refusal_never_kept_and_never_an_internal_error(tmp_path, monkeypatch) -> None:
    stored = store_clip(tmp_path / "stored.mov", times_of(every(89, 24)), 2)
    probe = clip_io.probe_clip(stored)
    real = clip_io._run_quietly

    def as_before(command, *args, **kwargs):
        # The copy's encode as it was before this unit: the encoder left to count in its own guessed time base
        if "-enc_time_base" in command and "-movflags" in command:
            at = command.index("-enc_time_base")
            command = [*command[:at], *command[at + 2:]]
        return real(command, *args, **kwargs)

    monkeypatch.setattr(clip_io, "_run_quietly", as_before)
    made = clip_io.make_playback_copy(stored, tmp_path / "c.encoded", tmp_path / "c.mp4", probe, None, threads=1,
                                      min_psnr_db=contracts.PLAYBACK_COPY_MIN_PSNR_DB)
    assert made is None
    assert sorted(p.name for p in tmp_path.iterdir()) == ["stored.mov"]
    # The same clip with the copy's own encode: kept
    monkeypatch.setattr(clip_io, "_run_quietly", real)
    kept = clip_io.make_playback_copy(stored, tmp_path / "d.encoded", tmp_path / "d.mp4", probe, None, threads=1,
                                      min_psnr_db=contracts.PLAYBACK_COPY_MIN_PSNR_DB)
    assert kept is not None and seconds(kept.path) == seconds(stored)


def finished(client: TestClient, job: dict) -> dict:
    deadline = time.monotonic() + JOB_BOUND_S
    while job["state"] in ("queued", "running"):
        assert time.monotonic() < deadline, "the job did not end within the test's bound"
        time.sleep(POLL_S)
        job = client.get(f"/api/ingest/jobs/{job['id']}").json()
    return job


@pytest.mark.parametrize("gaps", [every(59, 8), [20] * 8 + [15, 25] + [20] * 8 + [21, 40] + [20] * 8 + [21, 25, 15]],
                         ids=["a 21 every 8", "15, 21, 25 and 40"])
def test_a_restored_clip_of_uneven_gaps_is_shown_from_its_copy_made_by_the_restore_and_again_at_first_need(tmp_path, gaps) -> None:
    original = store_clip(tmp_path / "original.mp4", times_of(gaps), 3, container="mp4", crf=16)
    uploads = IngestStore(tmp_path / "store", max_bytes=200_000_000)
    app = create_app()
    app.dependency_overrides[ingest_router.get_ingest_store] = lambda: uploads
    with TestClient(app) as client:
        answer = client.post("/api/ingest", content=original.read_bytes(), headers={"content-type": "video/mp4"})
        assert answer.status_code in (200, 201), answer.text
        sha = answer.json()["sourceAsset"]["sha256"]
        job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
        assert job["state"] == "succeeded", job
        vid = job["variantId"]
        folder = tmp_path / "store" / sha[:2] / sha / "variants" / vid
        shown = client.get(f"/api/media/{sha}/variants/{vid}").json()
        assert "playbackCopy" in shown["variant"], shown
        assert media_jobs.NOTE_NO_PLAYBACK not in shown["attempt"]["measured"]["notes"]
        assert seconds(folder / "playback.mp4") == seconds(folder / "variant.mp4") == seconds(original)
        # A clip stored with no copy gets the same one at first need
        for name in ("playback.json", "playback.mp4"):
            (folder / name).unlink()
        started = client.post(f"/api/media/{sha}/variants/{vid}/playback")
        assert started.status_code == 202, started.text
        assert finished(client, started.json())["state"] == "succeeded"
        assert seconds(folder / "playback.mp4") == seconds(folder / "variant.mp4")
