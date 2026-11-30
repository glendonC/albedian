"""playback-firstneed-job (DECIDED-BY-LEAD 22:19 on 24 Nov and 04:47 on 25 Nov; REQ-JOB-10): a restored clip stored with
no playback copy gets one at first need, through `POST /api/media/{sha256}/variants/{variantId}/playback`, made and
gated as a new restoration's and placed beside the variant already published; a gate's refusal is that job's answer
while its revision stands; a clip it cannot copy never gets a job. Every clip here is synthetic (ffmpeg's own sky)."""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from services.api import create_app
from services.contracts import jobs as job_contract
from services.contracts import media as contracts
from services.ingest import router as ingest_router
from services.ingest.job_store import JobStore
from services.ingest.store import IngestStore
from services.media import clip_io, playback_jobs

POLL_S = 0.1
JOB_BOUND_S = 240.0
SKY = "color=c=0x181818:s=96x64:r=30:d=0.5,noise=alls=14:allf=t"
# This revision of the copy's producer, and another one, so no test here moves when the revision is raised
HERE = playback_jobs.PLAYBACK_PRODUCER.as_record()
ANOTHER = {**HERE, "revision": HERE["revision"] + 1}


def finished(client: TestClient, job: dict) -> dict:
    deadline = time.monotonic() + JOB_BOUND_S
    while job["state"] in ("queued", "running"):
        assert time.monotonic() < deadline, "the job did not end within the test's bound"
        time.sleep(POLL_S)
        job = client.get(f"/api/ingest/jobs/{job['id']}").json()
    return job


TEN_BIT = ("-c:v", "libx265", "-x265-params", "log-level=error", "-pix_fmt", "yuv420p10le", "-tag:v", "hvc1")
# AUDIT-B's two 10-bit clips a keyframe interval of one frame reaches (playback-tenbit-job version two): one frame, and
# three frames at 2 a second, as a slow night-sky timelapse is
SLOW_SKY = "color=c=0x181818:s=96x64:r=2:d=1.5,noise=alls=14:allf=t"


def clip(path: Path, *codec: str, source: str = SKY) -> bytes:
    made = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-v", "error", "-f", "lavfi", "-i", source, *codec, str(path)],
                          capture_output=True, stdin=subprocess.DEVNULL)
    assert made.returncode == 0, made.stderr[-400:]
    return path.read_bytes()


@pytest.fixture(scope="module")
def stored(tmp_path_factory):
    """One store with an 8-bit clip and three 10-bit ones (at 30 frames a second, of one frame, and at 2 a second) each
    restored ready: the client, the store root, and for each the upload's hash, its folder and its variant id."""
    base = tmp_path_factory.mktemp("firstneed")
    store_root = base / "store"
    uploads = IngestStore(store_root, max_bytes=200_000_000)
    app = create_app()
    app.dependency_overrides[ingest_router.get_ingest_store] = lambda: uploads
    done = {}
    with TestClient(app) as client:
        for name, codec, source in (("eight", ("-c:v", "libx264", "-pix_fmt", "yuv420p"), SKY), ("ten", TEN_BIT, SKY),
                                    ("ten_one", ("-frames:v", "1", *TEN_BIT), SKY), ("ten_slow", TEN_BIT, SLOW_SKY)):
            data = clip(base / f"{name}.mp4", *codec, source=source)
            answer = client.post("/api/ingest", content=data, headers={"content-type": "video/mp4"})
            assert answer.status_code in (200, 201), answer.text
            sha = answer.json()["sourceAsset"]["sha256"]
            job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
            assert job["state"] == "succeeded", job
            done[name] = (sha, store_root / sha[:2] / sha, job["variantId"])
        yield client, store_root, done


def take_copy_away(folder: Path, vid: str) -> None:
    """As a restoration stored before restore revision 16: its folder without a playback copy."""
    for name in ("playback.json", "playback.mp4"):
        path = folder / "variants" / vid / name
        if path.exists():
            path.unlink()


def test_a_restored_clip_stored_without_a_copy_gets_one_at_first_need_and_its_own_files_stay_as_they_were(stored) -> None:
    client, _, done = stored
    sha, folder, vid = done["eight"]
    take_copy_away(folder, vid)
    variant_folder = folder / "variants" / vid
    before = {p.name: p.read_bytes() for p in variant_folder.iterdir()}
    assert "playbackCopy" not in client.get(f"/api/media/{sha}/variants/{vid}").json()["variant"]
    started = client.post(f"/api/media/{sha}/variants/{vid}/playback")
    assert started.status_code == 202, started.text
    job = started.json()
    job_contract.UploadJob.model_validate(job)
    assert (job["kind"], job["request"], "graphId" in job) == ("playback_copy", {"kind": "playback_copy", "variantId": vid}, False)
    ended = finished(client, job)
    assert ended["state"] == "succeeded" and ended["variantId"] == vid, ended
    assert ended["producer"] == playback_jobs.PLAYBACK_PRODUCER.as_record()
    copy = client.get(f"/api/media/{sha}/variants/{vid}").json()["variant"]["playbackCopy"]
    served = client.get(copy["uri"])
    assert served.status_code == 200 and hashlib.sha256(served.content).hexdigest() == copy["sha256"]
    assert copy["minPsnrDb"] >= contracts.PLAYBACK_COPY_MIN_PSNR_DB
    # The variant's own file and records are the bytes they were; only the copy and its record are new, each 0400
    after = {p.name: p.read_bytes() for p in variant_folder.iterdir()}
    assert {k: v for k, v in after.items() if not k.startswith("playback.")} == before
    assert all(os.stat(variant_folder / n).st_mode & 0o777 == 0o400 for n in ("playback.json", "playback.mp4"))
    # Asked again: the copy exists, so no job
    again = client.post(f"/api/media/{sha}/variants/{vid}/playback")
    assert (again.status_code, again.json()) == (409, {"detail": "that variant has a playback copy"})


def test_a_stored_gate_refusal_is_the_answer_under_its_own_revision_and_tried_again_under_another(stored) -> None:
    client, store_root, done = stored
    sha, folder, vid = done["eight"]
    take_copy_away(folder, vid)
    jobs = JobStore(IngestStore(store_root, max_bytes=200_000_000))
    refusal = {"id": f"job_{sha[:16]}" + "a" * 16, "sourceAssetSha256": sha, "kind": "playback_copy", "state": "failed",
               "createdAtUTC": "2031-05-02T19:20:00Z", "startedAtUTC": "2031-05-02T19:20:01Z",
               "finishedAtUTC": "2031-05-02T19:20:02Z", "stages": [], "error": job_contract.PLAYBACK_GATE_REFUSED,
               "producer": HERE, "request": {"kind": "playback_copy", "variantId": vid}}
    jobs.write_record(refusal)
    answer = client.post(f"/api/media/{sha}/variants/{vid}/playback")
    assert answer.status_code == 200 and answer.json()["id"] == refusal["id"], answer.text
    # Another revision's refusal is no answer: a new job runs, and copies the clip
    jobs.write_record({**refusal, "id": f"job_{sha[:16]}" + "b" * 16, "createdAtUTC": "2031-05-02T19:21:00Z",
                       "startedAtUTC": "2031-05-02T19:21:01Z", "finishedAtUTC": "2031-05-02T19:21:02Z",
                       "producer": ANOTHER})
    newer = client.post(f"/api/media/{sha}/variants/{vid}/playback")
    assert newer.status_code == 202, newer.text
    assert finished(client, newer.json())["state"] == "succeeded"


def test_a_ten_bit_clip_gets_its_copy_at_first_need_in_its_own_bit_depth(stored) -> None:
    client, _, done = stored
    sha, folder, vid = done["ten"]
    take_copy_away(folder, vid)
    started = client.post(f"/api/media/{sha}/variants/{vid}/playback")
    assert started.status_code == 202, started.text
    assert finished(client, started.json())["state"] == "succeeded"
    copy = client.get(f"/api/media/{sha}/variants/{vid}").json()["variant"]["playbackCopy"]
    assert copy["codecs"].startswith("hvc1.2.4.L")


@pytest.mark.parametrize("name, frames", [("ten_one", 1), ("ten_slow", 3)])
def test_a_ten_bit_clip_of_one_frame_or_a_slow_rate_is_restored_with_its_main_10_copy_and_gets_one_at_first_need(
        stored, name: str, frames: int) -> None:
    # playback-tenbit-job version two (AUDIT-B's verdict of 25 Nov): version one's encoder wrote Main 10 Intra here, the
    # restoration kept no copy and said nothing, and every first-need job stopped on an internal error
    client, _, done = stored
    sha, folder, vid = done[name]
    variant = folder / "variants" / vid
    assert clip_io.probe_clip(variant / "variant.mp4").frame_count == frames
    restored = json.loads((variant / "playback.json").read_bytes())
    assert restored["codecs"].startswith("hvc1.2.4.L")
    assert job_contract.PLAYBACK_GATE_REFUSED not in json.loads((variant / "attempt.json").read_bytes())["measured"]["notes"]
    take_copy_away(folder, vid)
    started = client.post(f"/api/media/{sha}/variants/{vid}/playback")
    assert started.status_code == 202, started.text
    ended = finished(client, started.json())
    assert ended["state"] == "succeeded", ended
    copy = client.get(f"/api/media/{sha}/variants/{vid}").json()["variant"]["playbackCopy"]
    assert copy["codecs"] == clip_io.hevc_codec_string(variant / "playback.mp4") and copy["codecs"].startswith("hvc1.2.4.L")


def test_a_ten_bit_copy_whose_stream_is_not_main_10_ends_with_the_gates_sentence_never_an_internal_error(
        stored, monkeypatch, tmp_path) -> None:
    # The encoder as version one called it (keyint 1, Main 10 Intra): the job's answer is the gate's fixed sentence,
    # which a later start answers without a new job, and nothing is placed
    _, _, done = stored
    sha, folder, vid = done["ten_one"]
    take_copy_away(folder, vid)
    monkeypatch.setattr(clip_io, "HEVC_MIN_KEYINT", 1, raising=False)
    partials = [str(tmp_path / "encoded.part"), str(tmp_path / "playback.part")]
    out = playback_jobs.playback_copy_in_child(str(folder), vid, partials, lambda *args: None, workers=1)
    assert out == {"status": "failed", "failureReason": job_contract.PLAYBACK_GATE_REFUSED}
    assert not (folder / "variants" / vid / "playback.json").exists() and list(tmp_path.iterdir()) == []


def test_a_clip_the_job_cannot_copy_is_refused_with_the_typed_answer_and_gets_no_job(stored, monkeypatch) -> None:
    client, store_root, done = stored
    sha, folder, vid = done["eight"]
    take_copy_away(folder, vid)
    # A stored format the gate does not measure in, as the route sees it
    monkeypatch.setattr(playback_jobs, "copyable", lambda stored_file: False)
    jobs_before = sorted(p.name for p in (folder / "jobs").iterdir())
    answer = client.post(f"/api/media/{sha}/variants/{vid}/playback")
    assert (answer.status_code, answer.json()) == (422, {"detail": job_contract.PLAYBACK_NOT_COPYABLE})
    assert sorted(p.name for p in (folder / "jobs").iterdir()) == jobs_before


def test_no_job_is_made_for_what_is_not_a_stored_restored_clip(stored) -> None:
    client, _, done = stored
    sha, _, vid = done["eight"]
    assert client.post(f"/api/media/{sha}/variants/var_{'0' * 16}/playback").status_code == 404
    assert client.post(f"/api/media/{'0' * 64}/variants/{vid}/playback").status_code == 404


def test_the_childs_own_gate_refusal_ends_with_its_fixed_sentence_and_places_nothing(stored, monkeypatch, tmp_path) -> None:
    _, _, done = stored
    sha, folder, vid = done["eight"]
    take_copy_away(folder, vid)
    monkeypatch.setattr(playback_jobs, "PLAYBACK_COPY_MIN_PSNR_DB", 99)
    partials = [str(tmp_path / "encoded.part"), str(tmp_path / "playback.part")]
    out = playback_jobs.playback_copy_in_child(str(folder), vid, partials, lambda *args: None, workers=1)
    assert out == {"status": "failed", "failureReason": job_contract.PLAYBACK_GATE_REFUSED}
    assert not (folder / "variants" / vid / "playback.json").exists() and list(tmp_path.iterdir()) == []


def test_a_lossless_file_changed_under_the_copy_ends_it_with_the_changed_sentence(stored, monkeypatch, tmp_path) -> None:
    _, _, done = stored
    sha, folder, vid = done["eight"]
    take_copy_away(folder, vid)
    monkeypatch.setattr(playback_jobs, "_sha256", lambda path: "0" * 64)
    made = []
    monkeypatch.setattr(clip_io, "make_playback_copy", lambda *args, **kwargs: made.append(1))
    out = playback_jobs.playback_copy_in_child(str(folder), vid, [str(tmp_path / "e"), str(tmp_path / "p")],
                                               lambda *args: None, workers=1)
    assert out == {"status": "failed", "failureReason": "The restored clip changed while its copy was made."}
    # A file already changed is never copied: the check comes before the work
    assert made == []


def test_only_this_revisions_gate_refusal_answers(stored) -> None:
    base = {"error": job_contract.PLAYBACK_GATE_REFUSED, "producer": HERE}
    assert playback_jobs.gate_refused_here(base)
    assert not playback_jobs.gate_refused_here({**base, "producer": ANOTHER})
    assert not playback_jobs.gate_refused_here({**base, "error": "The playback copy stopped at its time limit."})
    assert not playback_jobs.gate_refused_here({**base, "producer": {"name": "albedian.restore", "revision": 1}})
    assert clip_io.PLAYBACK_GATE_FORMATS
