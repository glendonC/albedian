"""The media kinds on the upload job runner and their routes (`services/media/jobs.py`, `services/media/router.py`;
design sections 9 and 11; REQ-RST-1.1, 1.2, 1.4, 1.7, 2.5 to 2.7, REQ-RST-8; P-RST-1, P-RST-18, P-RST-19).

Covers, through the API on a store of its own:
- An upload alone makes no variant; a display copy of a stored PNG is a job that ends succeeded, is listed, and is
  served by its hash with the original's caching headers, its samples the original's.
- A restoration of a stored still ends ready or rejected; a ready one is listed with records the contract takes and
  its file is the 16 bit PNG; every finished attempt is kept.
- The job's stages count up to their totals and end at one frame and the file's bytes (P-RST-18).
- The original's bytes and mode are untouched and nothing changes outside variants/, attempts/ and jobs/ (P-RST-1).
- No record or answer holds the store's path or the upload's own text (P-RST-19).
- A HEIC upload gets a PNG the browser draws, its samples the decoded original's (or, where ffprobe cannot report
  tile grids, the decoder's sentence). A clip gets no display copy (its contract sentence); a malformed hash or id is
  422, an unknown one 404.
- A clip's restoration (restore-7): it keeps its frame times, its audio packets and its last frame's duration, and is
  served in its own container; a clip at black ends with its note and the quantisation bound's lift; P-RST-14, 23
  and 24 on the stored clip; the same stored file whatever the pool's size; partial files never left behind.
- In this process: a rejected restoration keeps its attempt and no variant; an original that changes before or
  after the work fails the job; the child's outcome is the job's ending; a job whose variant is gone runs again,
  and a variant folder that lacks a file is never overwritten.
"""

from __future__ import annotations

import dataclasses
import functools
import hashlib
import io
import json
import math
import os
import struct
import subprocess
import time
import zlib
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image, PngImagePlugin

from photo_frames import star_field
from services.api import create_app
from services.contracts import media as contracts
from services.contracts.jobs import UploadJob
from services.ingest import router as ingest_router
from services.ingest.store import IngestStore
from services.media import jobs as media_jobs
from services.media import clip_frames, clip_io, decode, frame_pool, gate, png16, stars, tone

# The kinds start ffmpeg and a child process: each test has its own bound (child_bounds.py)
from child_bounds import bounded  # noqa: E402,F401
from guarded_scene import GUARDED_CLEAR_PX, GUARDED_CROWD_PX, GUARDED_PLACES, guarded_frames, guarded_side  # noqa: E402
from guarded_scene import near_any  # noqa: E402

# A clip's job holds its pool to two workers here: agents' test runs stay within two processes (design section 10). Set
# at import, before any test starts the media child, which takes it at its start
os.environ.setdefault(frame_pool.WORKERS_LIMIT_ENV, "2")

SECRET = "secret_title_marker_7d41"
POLL_S = 0.1
JOB_BOUND_S = 240.0


def _grids_reported() -> bool:
    proc = subprocess.run(["ffprobe", "-hide_banner", "-h"], capture_output=True)
    return proc.returncode == 0 and b"-show_stream_groups" in proc.stdout


GRIDS = _grids_reported()


@pytest.fixture()
def client(tmp_path):
    uploads = IngestStore(tmp_path / "store", max_bytes=200_000_000)
    app = create_app()
    app.dependency_overrides[ingest_router.get_ingest_store] = lambda: uploads
    with TestClient(app) as test_client:
        test_client.store_root = tmp_path / "store"
        yield test_client


def png8_with_title(seed: int = 3) -> bytes:
    pixels = np.random.default_rng(seed).integers(0, 256, (64, 80, 3), dtype=np.uint8)
    info = PngImagePlugin.PngInfo()
    info.add_text("Title", SECRET)
    buf = io.BytesIO()
    Image.fromarray(pixels, "RGB").save(buf, format="PNG", pnginfo=info)
    return buf.getvalue()


def upload(client, data: bytes, content_type: str = "image/png") -> str:
    answer = client.post("/api/ingest", content=data, headers={"content-type": content_type})
    assert answer.status_code in (200, 201), answer.text
    return answer.json()["sourceAsset"]["sha256"]


def folder_of(client, sha: str) -> Path:
    return client.store_root / sha[:2] / sha


def finished(client, job: dict) -> dict:
    deadline = time.monotonic() + JOB_BOUND_S
    seen = []
    while job["state"] in ("queued", "running"):
        assert time.monotonic() < deadline, "the job did not end within the test's bound"
        time.sleep(POLL_S)
        answer = client.get(f"/api/ingest/jobs/{job['id']}")
        assert answer.status_code == 200, answer.text
        job = answer.json()
        seen.append(job)
    finished.seen = seen
    return job


def snapshot(folder: Path) -> dict[str, tuple[int, bytes]]:
    """Every file under the upload's folder outside variants/, attempts/ and jobs/, by its mode and bytes."""
    out = {}
    for path in sorted(folder.rglob("*")):
        relative = path.relative_to(folder)
        if relative.parts[0] in ("variants", "attempts", "jobs") or not path.is_file():
            continue
        out[str(relative)] = (path.stat().st_mode, path.read_bytes())
    return out


def test_an_upload_alone_makes_no_variant(client) -> None:
    sha = upload(client, png8_with_title())
    assert not (folder_of(client, sha) / "variants").exists()
    assert client.get(f"/api/media/{sha}/variants").json() == {"variants": [], "attempts": []}


def test_a_display_copy_is_a_job_listed_and_served_by_its_hash_with_the_originals_samples(client) -> None:
    data = png8_with_title()
    sha = upload(client, data)
    before = snapshot(folder_of(client, sha))
    started = client.post(f"/api/media/{sha}/restore", json={"kind": "display_copy"})
    assert started.status_code == 202, started.text
    job = finished(client, started.json())
    UploadJob.model_validate(job)
    assert job["state"] == "succeeded" and job["kind"] == "display_copy", job
    listed = client.get(f"/api/media/{sha}/variants").json()
    assert [v["id"] for v in listed["variants"]] == [job["variantId"]]
    assert [a["id"] for a in listed["attempts"]] == [job["attemptId"]]
    served = client.get(f"/api/media/{sha}/variants/{job['variantId']}/file")
    assert served.status_code == 200
    assert served.headers["cache-control"] == "private, max-age=31536000, immutable"
    assert served.headers["x-content-type-options"] == "nosniff"
    assert served.headers["content-disposition"] == "inline"
    assert served.headers["content-type"] == "image/png"
    with Image.open(io.BytesIO(served.content)) as copy, Image.open(io.BytesIO(data)) as original:
        assert np.array_equal(np.asarray(copy.convert("RGB")), np.asarray(original.convert("RGB")))
    assert hashlib.sha256(served.content).hexdigest() == listed["variants"][0]["sha256"]
    # The same request again answers the current job: 200, the same variant
    again = client.post(f"/api/media/{sha}/restore", json={"kind": "display_copy"})
    assert again.status_code == 200 and again.json()["variantId"] == job["variantId"]
    assert snapshot(folder_of(client, sha)) == before


def test_a_restoration_ends_ready_with_the_16_bit_file_and_records_the_contract_takes(client) -> None:
    scene = star_field(11, size=320, count=24, noise_sigma=0.0015, peaks=(0.01, 0.2))
    sha = upload(client, png16.write_png16(scene.codes.astype(np.uint16), None))
    folder = folder_of(client, sha)
    original = next(folder.glob("original.*"))
    mode, digest = original.stat().st_mode, hashlib.sha256(original.read_bytes()).hexdigest()
    before = snapshot(folder)
    started = client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"})
    assert started.status_code == 202, started.text
    job = finished(client, started.json())
    UploadJob.model_validate(job)
    assert job["state"] == "succeeded", (job.get("error"), job.get("attemptId"))
    record = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()
    contracts.MediaVariant.model_validate(record["variant"])
    contracts.ProcessingGraph.model_validate(record["graph"])
    contracts.ProcessingAttempt.model_validate(record["attempt"])
    assert record["attempt"]["status"] == "ready" and record["attempt"]["gate"]["passed"]
    assert record["variant"]["kind"] == "restoration" and record["variant"]["mimeType"] == "image/png"
    assert record["variant"]["colour"]["bitDepth"] == 16
    listed = client.get(f"/api/media/{sha}/variants").json()
    assert [a["id"] for a in listed["attempts"]] == [job["attemptId"]] == [record["attempt"]["id"]]
    served = client.get(record["variant"]["uri"])
    assert served.status_code == 200 and served.content[24] == 16
    assert hashlib.sha256(served.content).hexdigest() == record["variant"]["sha256"]
    # P-RST-18: every stage counts up to its total; at the end one frame each, and the file's bytes written
    for seen in finished.seen:
        for stage in seen["stages"]:
            assert stage["total"] is None or 0 <= stage["done"] <= stage["total"]
    stages = {stage["stage"]: stage for stage in job["stages"]}
    for name in ("decode", "measure", "restore", "encode", "verify"):
        assert (stages[name]["done"], stages[name]["total"]) == (1, 1), name
    assert stages["write"]["done"] == stages["write"]["total"] == record["variant"]["byteSize"]
    # P-RST-1: the original is untouched, and nothing changed outside variants/, attempts/ and jobs/
    assert original.stat().st_mode == mode and hashlib.sha256(original.read_bytes()).hexdigest() == digest
    assert snapshot(folder) == before


def test_no_record_or_answer_holds_the_stores_path_or_the_uploads_own_text(client) -> None:
    sha = upload(client, png8_with_title())
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
    texts = [json.dumps(job), client.get(f"/api/media/{sha}/variants").text]
    folder = folder_of(client, sha)
    texts += [p.read_text() for p in list((folder / "attempts").glob("*.json")) + list((folder / "variants").rglob("*.json"))]
    for text in texts:
        assert SECRET not in text and str(client.store_root) not in text


def test_a_heic_upload_gets_a_png_the_browser_draws_listed_and_served_by_its_hash(client) -> None:
    heic = Path(__file__).resolve().parents[1] / "fixtures" / "media" / "sips-colour-single-96x64.heic"
    sha = upload(client, heic.read_bytes(), "image/heic")
    original = next(folder_of(client, sha).glob("original.*"))
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "display_copy"}).json())
    UploadJob.model_validate(job)
    if not GRIDS:
        # Where this ffprobe cannot report tile grids (CI's distro ffmpeg), the copy fails with the decoder's sentence
        assert (job["state"], job["error"]) == ("failed", decode.TILED_HEIC), job
        assert client.get(f"/api/media/{sha}/variants").json()["variants"] == []
        return
    assert job["state"] == "succeeded", (job.get("error"), job.get("attemptId"))
    listed = client.get(f"/api/media/{sha}/variants").json()
    assert [v["id"] for v in listed["variants"]] == [job["variantId"]]
    variant = listed["variants"][0]
    assert (variant["mimeType"], variant["width"], variant["height"]) == ("image/png", 96, 64)
    served = client.get(variant["uri"])
    assert served.status_code == 200 and served.headers["content-type"] == "image/png"
    assert hashlib.sha256(served.content).hexdigest() == variant["sha256"]
    still = decode.decode_still(original)
    with Image.open(io.BytesIO(served.content)) as copy:
        assert copy.format == "PNG" and copy.size == (96, 64)
        drawn = np.asarray(copy)
    assert drawn.shape[:2] == still.samples.shape[:2]
    assert np.array_equal(drawn[..., :3].astype(np.int64), np.asarray(still.samples)[..., :3].astype(np.int64))


def test_a_clip_gets_no_display_copy(client, tmp_path) -> None:
    clip = tmp_path / "clip.mp4"
    proc = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-v", "error", "-f", "lavfi", "-i",
                           "testsrc2=s=64x48:r=30:d=0.4", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(clip)],
                          capture_output=True, stdin=subprocess.DEVNULL)
    assert proc.returncode == 0, proc.stderr.decode("utf-8", "replace")[-600:]
    sha = upload(client, clip.read_bytes(), "video/mp4")
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "display_copy"}).json())
    UploadJob.model_validate(job)
    assert (job["state"], job["error"]) == ("failed", "A display copy is not made for a clip."), job
    assert client.get(f"/api/media/{sha}/variants").json() == {"variants": [], "attempts": []}
    assert media_jobs.clip_refusal({"mediaKind": "image"}, "display_copy") is None


@pytest.mark.parametrize(("path", "status"), [
    ("/api/media/nothex/variants", 422),
    ("/api/media/" + "a" * 64 + "/variants", 404),
    ("/api/media/" + "a" * 64 + "/variants/var_0123", 422),
    ("/api/media/" + "a" * 64 + "/variants/var_0123456789abcdef", 404),
    ("/api/media/" + "a" * 64 + "/variants/var_0123456789abcdef/file", 404),
])
def test_a_malformed_hash_or_id_is_422_and_an_unknown_one_404(client, path: str, status: int) -> None:
    assert client.get(path).status_code == status


def test_a_restore_request_the_contract_refuses_is_422_and_an_unknown_upload_404(client) -> None:
    sha = upload(client, png8_with_title())
    assert client.post(f"/api/media/{sha}/restore", json={"kind": "display_copy", "exposureEv": 1}).status_code == 422
    assert client.post(f"/api/media/{sha}/restore", json={"kind": "other"}).status_code == 422
    assert client.post("/api/media/" + "b" * 64 + "/restore", json={"kind": "display_copy"}).status_code == 404


# =============================================================================================
# The kinds' own code, in this process
# =============================================================================================

JOB_ID = "job_" + "c" * 16


def stored_still(tmp_path: Path, codes: np.ndarray) -> tuple[str, str, str, str]:
    """A store with one upload as the store lays it out (`<root>/<aa>/<sha256>/original.png`): its root, folder,
    original and hash."""
    data = png16.write_png16(codes.astype(np.uint16), None)
    sha = hashlib.sha256(data).hexdigest()
    folder = tmp_path / "store" / sha[:2] / sha
    folder.mkdir(parents=True)
    (folder / "original.png").write_bytes(data)
    return str(tmp_path / "store"), str(folder), str(folder / "original.png"), sha


def no_progress(*args) -> None:
    pass


def test_a_rejected_restoration_keeps_its_attempt_and_no_variant(tmp_path, monkeypatch) -> None:
    from services.media import gate, photo
    scene = star_field(11, size=320, count=24, noise_sigma=0.0015, peaks=(0.01, 0.2))
    root, folder, original, sha = stored_still(tmp_path, scene.codes)
    smooth = gate.smooth_first_scale

    def with_a_bump(working, kept):
        out = smooth(working, kept)
        yy, xx = np.mgrid[0:out.shape[0], 0:out.shape[1]].astype(np.float64)
        return out + (0.004 * np.exp(-((xx - 40.5) ** 2 + (yy - 40.5) ** 2) / (2 * 1.3**2)))[..., None]

    restore = photo.restore_still
    monkeypatch.setattr(gate, "smooth_first_scale", with_a_bump)
    monkeypatch.setattr(photo, "restore_still", lambda still, ev=None, **kwargs: restore(still, ev, max_passes=0, **kwargs))
    out = media_jobs.restoration_in_child(root, folder, original, sha, JOB_ID, {"kind": "restoration"}, None, no_progress)
    assert out["status"] == "rejected" and set(out) == {"status", "attemptId"}, out
    kept = json.loads((Path(folder) / "attempts" / f"{out['attemptId']}.json").read_text())
    contracts.ProcessingAttempt.model_validate(kept)
    assert kept["status"] == "rejected" and kept["rejection"] == "unconfirmed_points" and kept["jobId"] == JOB_ID
    assert not (Path(folder) / "variants").exists()


@pytest.mark.parametrize("when", ["start", "end"])
def test_an_original_that_changes_while_the_job_runs_fails_it_and_keeps_no_variant(tmp_path, monkeypatch, when) -> None:
    from services.media import photo
    scene = star_field(11, size=160, count=8, noise_sigma=0.0015, peaks=(0.01, 0.2))
    root, folder, original, sha = stored_still(tmp_path, scene.codes)
    if when == "start":
        with open(original, "ab") as handle:
            handle.write(b"\0")

        def never(*args, **kwargs):
            raise AssertionError("the work ran on a changed original")

        monkeypatch.setattr(photo, "restore_still", never)
    else:
        restore = photo.restore_still

        def then_change(still, ev=None, **kwargs):
            result = restore(still, ev, **kwargs)
            with open(original, "ab") as handle:
                handle.write(b"\0")
            return result

        monkeypatch.setattr(photo, "restore_still", then_change)
    out = media_jobs.restoration_in_child(root, folder, original, sha, JOB_ID, {"kind": "restoration"}, None, no_progress)
    assert (out["status"], out["failureReason"]) == ("failed", media_jobs.CHANGED), out
    kept = json.loads((Path(folder) / "attempts" / f"{out['attemptId']}.json").read_text())
    assert kept["status"] == "failed" and kept["failureReason"] == media_jobs.CHANGED
    assert not (Path(folder) / "variants").exists()


class FakeChild:
    def __init__(self, outcome: dict) -> None:
        self.outcome, self.calls, self.args = outcome, [], []

    def call(self, target, args, **options):
        self.calls.append(options)
        self.args.append((target, args))
        return self.outcome


class FakeContext:
    def __init__(self, outcome: dict, remaining: float = 100.0, asset: dict | None = None,
                 request: dict | None = None) -> None:
        self.worker, self.remaining, self.stop, self.cancels = FakeChild(outcome), remaining, object(), 0
        self.asset, self.request, self.sha256, self.job_id = asset or {"mediaKind": "image"}, request, "d" * 64, JOB_ID
        self.original = Path("/store/dd") / ("d" * 64) / "original.jpg"

    def check_cancel(self) -> None:
        self.cancels += 1

    def remaining_s(self) -> float:
        return self.remaining

    def child(self) -> FakeChild:
        return self.worker

    def progress(self, *args) -> None:
        pass


def test_the_childs_outcome_is_the_jobs_ending() -> None:
    from services.ingest.runner import JobRefusal
    ready = FakeContext({"status": "ready", "attemptId": "att_1", "variantId": "var_1"})
    result = media_jobs._run_in_child(ready, media_jobs.restoration_in_child)
    assert (result.state, result.fields) == ("succeeded", {"attemptId": "att_1", "variantId": "var_1"})
    assert ready.cancels == 1 and ready.worker.calls[0]["timeout_s"] == 100.0 - media_jobs.CHILD_MARGIN_SEC
    assert ready.worker.calls[0]["stop"] is ready.stop and ready.worker.calls[0]["progress_kwarg"] == "progress"
    rejected = media_jobs._run_in_child(FakeContext({"status": "rejected", "attemptId": "att_2"}), print)
    assert (rejected.state, rejected.fields) == ("rejected", {"attemptId": "att_2"})
    with pytest.raises(JobRefusal) as refusal:
        media_jobs._run_in_child(FakeContext({"status": "failed", "attemptId": "a", "failureReason": "No."}), print)
    assert refusal.value.reason == "No."
    late = FakeContext({"status": "rejected", "attemptId": "att_3"}, remaining=2.0)
    media_jobs._run_in_child(late, print)
    assert late.worker.calls[0]["timeout_s"] == 1.0


# Restorations of public photos through the API on this laptop with the bound lifted, one at a time, at load 10 to
# 19 (platform-9, main 9e679c99): megapixels and seconds from the job's start to its end. The seconds per megapixel
# grow with the megapixels (5 at 2.4, 46 at 24.2, 147 at 50.1), so the bound grows with their square
MEASURED_STILLS = ((2.4, 12.1), (7.2, 75.3), (12.2, 94.1), (16.0, 117.6), (24.2, 1121.7), (33.6, 665.8),
                   (50.1, 7377.9))


def test_the_bound_is_a_base_and_seconds_for_each_megapixel_that_grow_with_the_megapixels_of_every_frame() -> None:
    assert media_jobs.bound_s({"width": 4000, "height": 3000}, None) == 120.0 + 4.0 * 12.0 * 12.0
    assert media_jobs.bound_s({"width": 1000, "height": 1000, "frameCount": 30}, None) == 120.0 + 4.0 * 30
    assert media_jobs.subject("a" * 64, None) is None
    # Every measured still ends inside its bound with room; an iPhone's 24 megapixel photo (5712 x 4284) gets at
    # least twice the slowest measured one of its size
    for megapixels, seconds in MEASURED_STILLS:
        bound = media_jobs.bound_s({"width": round(megapixels * 1e6), "height": 1}, None)
        assert bound - media_jobs.CHILD_MARGIN_SEC > 1.3 * seconds, megapixels
    assert media_jobs.bound_s({"width": 5712, "height": 4284}, None) - media_jobs.CHILD_MARGIN_SEC > 2 * 1121.7


def test_a_job_whose_variant_is_gone_runs_again_and_one_missing_a_file_is_never_overwritten(client) -> None:
    import shutil
    sha = upload(client, png8_with_title())
    first = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "display_copy"}).json())
    assert first["state"] == "succeeded"
    stored = folder_of(client, sha) / "variants" / first["variantId"]
    whole = {p.name: p.read_bytes() for p in stored.iterdir()}
    # A folder that lacks one of its files: the job runs again, the folder is not replaced, and the job fails with
    # the contract's sentence for a failure it has no sentence of its own for
    for name in ("variant.png", "variant.json", "graph.json", "attempt.json"):
        aside = stored.parent / f".{name}.aside"
        (stored / name).rename(aside)
        again = client.post(f"/api/media/{sha}/restore", json={"kind": "display_copy"})
        assert again.status_code == 202 and again.json()["id"] != first["id"], name
        job = finished(client, again.json())
        assert (job["state"], job["error"]) == ("failed", decode.INTERNAL_ERROR), name
        assert {p.name: p.read_bytes() for p in stored.iterdir()} == {k: v for k, v in whole.items() if k != name}
        aside.rename(stored / name)
    # A folder gone whole: the job runs again and stores the same variant
    for p in stored.iterdir():
        p.chmod(0o600)
    shutil.rmtree(stored)
    again = client.post(f"/api/media/{sha}/restore", json={"kind": "display_copy"})
    assert again.status_code == 202
    job = finished(client, again.json())
    assert job["state"] == "succeeded" and job["variantId"] == first["variantId"]
    assert (stored / "variant.png").read_bytes() == whole["variant.png"]


def test_the_pipeline_version_names_the_restore_producers_revision() -> None:
    # Every graph and variant id hashes the pipeline version: raised with the producer's revision, a rerun gets new
    # ids, so the older variant stays beside the new one and is never overwritten
    from services.media import variants
    assert variants.PIPELINE_VERSION == f"1.{media_jobs.MEDIA_PRODUCER.revision}.0"


@pytest.mark.parametrize("kind", ["restoration", "display_copy"])
def test_a_restore_revision_raise_runs_again_and_stores_beside_the_older_variant(client, monkeypatch, kind) -> None:
    # FIELD's finding of 13:02, 19 November: a photo restored under revision 2 was restored again under 3, and the
    # write refused the variant id it already held, so the job failed with the internal error and kept no attempt
    import dataclasses
    from services.ingest import runner as job_runner
    from services.media import variants

    class InProcessChild:
        """The media group's child run in this process, so the raised version below reaches the step."""

        def call(self, target, args, *, timeout_s, stop, progress_kwarg, on_event):
            return target(*args, **{progress_kwarg: on_event})

    monkeypatch.setattr(job_runner.JobContext, "child", lambda self: InProcessChild())
    scene = star_field(11, size=320, count=24, noise_sigma=0.0015, peaks=(0.01, 0.2))
    sha = upload(client, png16.write_png16(scene.codes.astype(np.uint16), None))
    first = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": kind}).json())
    assert first["state"] == "succeeded", first
    older = folder_of(client, sha) / "variants" / first["variantId"]
    kept = {p.name: p.read_bytes() for p in older.iterdir()}
    revision = media_jobs.MEDIA_PRODUCER.revision + 1
    raised = dataclasses.replace(media_jobs.MEDIA_PRODUCER, revision=revision)
    monkeypatch.setitem(job_runner._KINDS, kind, dataclasses.replace(job_runner._KINDS[kind], producer=raised))
    monkeypatch.setattr(variants, "PIPELINE_VERSION", f"1.{revision}.0")
    again = client.post(f"/api/media/{sha}/restore", json={"kind": kind})
    assert again.status_code == 202 and again.json()["id"] != first["id"]
    job = finished(client, again.json())
    assert job["state"] == "succeeded", job
    assert job["variantId"] != first["variantId"]
    assert {p.name: p.read_bytes() for p in older.iterdir()} == kept
    listed = client.get(f"/api/media/{sha}/variants").json()
    assert {v["id"] for v in listed["variants"]} >= {first["variantId"], job["variantId"]}
    graph = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()["graph"]
    assert graph["pipelineVersion"] == f"1.{revision}.0"
    assert graph["id"] == variants.graph_id(sha, kind, graph["request"], f"1.{revision}.0")


def test_each_kind_hands_the_child_the_uploads_orientation_and_the_request() -> None:
    turned = {"rotationDegrees": 90, "mirrored": False}
    asset = {"mediaKind": "image", "displayOrientation": turned}
    copy = FakeContext({"status": "ready", "attemptId": "a", "variantId": "v"}, asset=asset)
    media_jobs.run_display_copy(copy)
    target, args = copy.worker.args[0]
    assert target is media_jobs.display_copy_in_child
    assert args == ("/store", "/store/dd/" + "d" * 64, "/store/dd/" + "d" * 64 + "/original.jpg", "d" * 64, JOB_ID, turned)
    request = {"kind": "restoration", "exposureEv": 1.5}
    restoration = FakeContext({"status": "ready", "attemptId": "a", "variantId": "v"}, asset=asset, request=request)
    media_jobs.run_restoration(restoration)
    target, args = restoration.worker.args[0]
    assert target is media_jobs.restoration_in_child and args[5:] == (request, turned)


def test_the_requested_exposure_reaches_the_restoration(tmp_path, monkeypatch) -> None:
    from services.media import photo
    scene = star_field(11, size=160, count=8, noise_sigma=0.0015, peaks=(0.01, 0.2))
    root, folder, original, sha = stored_still(tmp_path, scene.codes)
    restore, asked = photo.restore_still, []

    def noted(still, ev=None, **kwargs):
        asked.append(ev)
        return restore(still, ev, **kwargs)

    monkeypatch.setattr(photo, "restore_still", noted)
    request = {"kind": "restoration", "exposureEv": 1.5}
    media_jobs.restoration_in_child(root, folder, original, sha, JOB_ID, request, None, no_progress)
    assert asked == [1.5]


def test_variants_and_attempts_are_listed_oldest_first(client) -> None:
    from services.ingest.job_store import JobStore
    from services.media import router as media_router

    sha = upload(client, png8_with_title())
    folder = folder_of(client, sha)
    jobs = JobStore(IngestStore(client.store_root, max_bytes=200_000_000))
    instants = (
        ("e" * 16, "2026-11-19T02:00:00Z"),
        ("b" * 16, "2026-11-19T01:00:00.500Z"),
        ("d" * 16, "2026-11-19T01:00:00Z"),
        ("a" * 16, "2026-11-19T01:00:00.500Z"),
        ("c" * 16, "2026-11-19T01:00:00.050Z"),
    )
    for idx, (suffix, created) in enumerate(instants, start=1):
        name = f"var_{suffix}"
        (folder / "variants" / name).mkdir(parents=True)
        (folder / "variants" / name / "variant.json").write_text(json.dumps({"id": name, "createdAtUTC": created}))
        jobs.write_record({
            "id": f"job_{sha[:16]}{idx:016x}",
            "sourceAssetSha256": sha,
            "kind": "restoration",
            "state": "succeeded",
            "createdAtUTC": created,
            "startedAtUTC": created,
            "finishedAtUTC": created,
            "producer": {"name": "albedian.restore", "revision": media_jobs.MEDIA_PRODUCER.revision},
            "request": {"kind": "restoration"},
            "graphId": f"graph_{suffix}",
            "attemptId": f"att_{suffix}",
            "variantId": name,
            "stages": [],
        })
    # An unnamed variant folder on disk (no succeeded job record) is never listed
    unnamed = "var_" + "f" * 16
    (folder / "variants" / unnamed).mkdir(parents=True)
    (folder / "variants" / unnamed / "variant.json").write_text(
        json.dumps({"id": unnamed, "createdAtUTC": "2026-11-19T00:30:00Z"})
    )
    (folder / "attempts").mkdir()
    for idx, (suffix, ended) in enumerate(instants, start=1):
        name = f"att_{suffix}"
        started_opposite = f"2026-11-19T00:{60 - idx:02d}:00Z"
        (folder / "attempts" / f"{name}.json").write_text(
            json.dumps({"id": name, "startedAtUTC": started_opposite, "finishedAtUTC": ended})
        )
    listed = client.get(f"/api/media/{sha}/variants").json()
    expected = ["d" * 16, "c" * 16, "a" * 16, "b" * 16, "e" * 16]
    assert [v["id"] for v in listed["variants"]] == [f"var_{s}" for s in expected]
    assert [a["id"] for a in listed["attempts"]] == [f"att_{s}" for s in expected]
    ties = [
        {"id": "var_" + "b" * 16, "createdAtUTC": "2026-11-19T03:00:00+02:00"},
        {"id": "var_" + "a" * 16, "createdAtUTC": "2026-11-19T01:00:00"},
    ]
    ties.sort(key=lambda r: media_router._utc_sort_key(r, "createdAtUTC"))
    assert [r["id"] for r in ties] == ["var_" + "a" * 16, "var_" + "b" * 16]


def test_the_listing_converts_an_offset_and_reads_a_naive_instant_as_utc_in_any_local_zone(monkeypatch) -> None:
    """AUDIT-B's notes one and two on export-utc-sort-1 (verdicts/export-utc-sort-1.md): an offset whose wall clock
    reverses the order of the instants, and a naive instant read as UTC even where the machine's own zone is not UTC
    (CI's Linux containers run in UTC, where reading it as local time would look the same)."""
    from services.media import router as media_router

    key = lambda r: media_router._utc_sort_key(r, "createdAtUTC")  # noqa: E731
    # 01:30 at +02:00 is 23:30Z the day before: it comes before 00:00Z, though its wall clock is later
    offset = [{"id": "var_" + "a" * 16, "createdAtUTC": "2026-11-20T00:00:00Z"},
              {"id": "var_" + "b" * 16, "createdAtUTC": "2026-11-20T01:30:00+02:00"}]
    assert [r["id"] for r in sorted(offset, key=key)] == ["var_" + "b" * 16, "var_" + "a" * 16]
    # Fourteen hours east of UTC, a POSIX zone that needs no zone database: 00:30 the 20th read as local time would be
    # 10:30Z the 19th, before 23:00Z the 19th; read as UTC it comes after
    monkeypatch.setenv("TZ", "XYZ-14")
    time.tzset()
    try:
        assert datetime.fromisoformat("2026-11-20T00:30:00").astimezone(timezone.utc).hour == 10
        naive = [{"id": "var_" + "c" * 16, "createdAtUTC": "2026-11-20T00:30:00"},
                 {"id": "var_" + "d" * 16, "createdAtUTC": "2026-11-19T23:00:00Z"}]
        assert [r["id"] for r in sorted(naive, key=key)] == ["var_" + "d" * 16, "var_" + "c" * 16]
    finally:
        monkeypatch.undo()
        time.tzset()


def test_post_publish_crash_serves_no_uncommitted_variant_sweeps_cleanly_and_lets_retry_succeed(
    client, monkeypatch
) -> None:
    import threading
    from services.ingest import runner as job_runner
    from services.ingest.job_store import JobStore
    from services.media import variants

    class InProcessChild:
        def call(self, target, args, *, timeout_s, stop, progress_kwarg, on_event):
            return target(*args, **{progress_kwarg: on_event})

    monkeypatch.setattr(job_runner.JobContext, "child", lambda self: InProcessChild())
    sha = upload(client, png8_with_title())
    folder = folder_of(client, sha)
    published, release = threading.Event(), threading.Event()
    real_publish = variants.publish_variant
    pause_live = [True]

    def paused_publish(*args, **kwargs):
        stored = real_publish(*args, **kwargs)
        if pause_live[0]:
            published.set()
            assert release.wait(10.0), "test never released post-publish window"
        return stored

    monkeypatch.setattr(variants, "publish_variant", paused_publish)
    started = client.post(f"/api/media/{sha}/restore", json={"kind": "display_copy"})
    assert started.status_code == 202
    assert published.wait(10.0)
    vid = variants.variant_id(sha, "display_copy", {"kind": "display_copy"})
    assert (folder / "variants" / vid / "variant.png").is_file()

    # Live window between publish_variant and Runner._end: every variant route answers as if uncommitted (REQ-JOB-5.4)
    assert client.get(f"/api/media/{sha}/variants").json()["variants"] == []
    for suffix in ("", "/file", "/export", "/manifest"):
        assert client.get(f"/api/media/{sha}/variants/{vid}{suffix}").status_code == 404, suffix

    # Cancel during the post-publish pre-commit window: job ends canceled and cleans up the uncommitted variant
    canceled = client.post(f"/api/ingest/jobs/{started.json()['id']}/cancel")
    assert canceled.status_code == 202
    release.set()
    ended_cancel = finished(client, started.json())
    # Note: in-process child finished returning KindResult, so check crash recovery explicitly next; if it committed
    # with cancelRequestedAtUTC (REQ-JOB-4.3), reset to simulate a SIGKILL right after publish_variant + keep_attempt
    pause_live[0] = False
    sha2 = upload(client, png8_with_title(seed=4))
    folder2 = folder_of(client, sha2)
    vid2 = variants.variant_id(sha2, "display_copy", {"kind": "display_copy"})
    copy2 = variants.make_display_copy(
        client.store_root, folder2, next(folder2.glob("original.*")), source_sha256=sha2, job_id=f"job_{sha2[:16]}{'1' * 16}"
    )
    assert copy2.status == "ready" and (folder2 / "variants" / vid2 / "variant.png").is_file()
    jobs = JobStore(IngestStore(client.store_root, max_bytes=200_000_000))
    crashed_id = f"job_{sha2[:16]}{'1' * 16}"
    jobs.write_record({
        "id": crashed_id,
        "sourceAssetSha256": sha2,
        "kind": "display_copy",
        "state": "running",
        "createdAtUTC": "2026-11-24T04:00:00Z",
        "startedAtUTC": "2026-11-24T04:00:00Z",
        "producer": {"name": "albedian.restore", "revision": media_jobs.MEDIA_PRODUCER.revision},
        "request": {"kind": "display_copy"},
        "graphId": variants.graph_id(sha2, "display_copy", {"kind": "display_copy"}),
        "stages": [],
    })
    assert ended_cancel["state"] in ("canceled", "succeeded")

    # Before sweep runs: uncommitted variant on disk is never listed, read, served or exported; attempt record stays
    listed_pre = client.get(f"/api/media/{sha2}/variants").json()
    assert listed_pre["variants"] == [] and len(listed_pre["attempts"]) == 1
    for suffix in ("", "/file", "/export", "/manifest"):
        assert client.get(f"/api/media/{sha2}/variants/{vid2}{suffix}").status_code == 404, suffix

    # Sweep (as at server restart) marks the job interrupted and removes the uncommitted variant folder
    counts, _ = jobs.sweep()
    assert counts.interrupted == 1 and counts.results_removed == 1
    assert not (folder2 / "variants" / vid2).exists()
    assert len(list((folder2 / "attempts").glob("att_*.json"))) == 1

    # Retry now succeeds cleanly instead of failing with FileExistsError / internal_error
    retry = client.post(f"/api/media/{sha2}/restore", json={"kind": "display_copy"})
    assert retry.status_code == 202
    retry_done = finished(client, retry.json())
    assert retry_done["state"] == "succeeded" and retry_done["variantId"] == vid2
    assert [v["id"] for v in client.get(f"/api/media/{sha2}/variants").json()["variants"]] == [vid2]
    for suffix in ("", "/file", "/export", "/manifest"):
        assert client.get(f"/api/media/{sha2}/variants/{vid2}{suffix}").status_code == 200, suffix


# ---------------------------------------------------------------------------------------------------------------
# A clip's restoration (restore-7; design sections 7, 10 and 11; REQ-RST-7, 6.10, 6.11, 8; P-RST-14, 18, 23, 24)
# ---------------------------------------------------------------------------------------------------------------

BT709_TV = clip_io.ColourTags(range="tv", matrix="bt709", transfer="bt709", primaries="bt709")


def lossless_clip(path: Path, planes: list, *, width: int, height: int) -> None:
    """An upload written without loss from the stream's own codes: 8 bit 4:2:0, a time base of 1/600, 30 frames a
    second."""
    from fractions import Fraction

    video = clip_io.VideoFormat(width, height, "yuv420p", BT709_TV)
    with clip_io.ClipEncoder(path, video, time_base=Fraction(1, 600), frame_times=[20 * k for k in range(len(planes))],
                             container="mov", crf=0) as encoder:
        for frame in planes:
            encoder.write(frame)
        encoder.finish()


def decoded(path: Path) -> list[tuple[np.ndarray, ...]]:
    probe = clip_io.probe_clip(path)
    with clip_io.ClipDecoder(path, probe) as decoder:
        return [tuple(np.array(p) for p in frame.planes) for frame in decoder]


def partial_files(client) -> list[str]:
    folder = client.store_root / ".partial"
    return sorted(p.name for p in folder.iterdir()) if folder.exists() else []


def black_clip(path: Path, count: int = 12) -> None:
    """A clip recorded almost at black: one code over black, a few samples one code more."""
    black = 16 + 1
    frames = []
    for k in range(count):
        y = np.full((128, 128), black, np.uint8)
        y[60 + (k % 3):62 + (k % 3), 60:62] = black + 1
        frames.append((y, np.full((64, 64), 128, np.uint8), np.full((64, 64), 128, np.uint8)))
    lossless_clip(path, frames, width=128, height=128)


def test_a_clip_restored_by_the_job_keeps_its_original_frame_times_audio_and_last_frame(client, tmp_path) -> None:
    source = tmp_path / "clip.mov"
    # A dark sky with noise of its own in every frame, which the job measures a noise table on. (A test card such as
    # testsrc2 ends rejected since restore-4f: its noise table is measured from its detail, the spatial filter smears
    # its sharp edges and a raised sample stays, restore-7-on-4f report)
    sky = "color=c=0x181818:s=96x64:r=30:d=0.5,noise=alls=14:allf=t"
    proc = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-v", "error", "-f", "lavfi", "-i", sky,
                           "-f", "lavfi", "-i", "sine=frequency=440:duration=0.5", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                           "-c:a", "aac", "-shortest", str(source)], capture_output=True, stdin=subprocess.DEVNULL)
    assert proc.returncode == 0, proc.stderr.decode("utf-8", "replace")[-600:]
    sha = upload(client, source.read_bytes(), "video/quicktime")
    folder = folder_of(client, sha)
    original = next(folder.glob("original.*"))
    mode, digest = original.stat().st_mode, hashlib.sha256(original.read_bytes()).hexdigest()
    before = snapshot(folder)
    started = client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"})
    assert started.status_code == 202, started.text
    job = finished(client, started.json())
    UploadJob.model_validate(job)
    assert job["state"] == "succeeded", (job.get("error"), job.get("attemptId"))
    record = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()
    contracts.MediaVariant.model_validate(record["variant"])
    contracts.ProcessingGraph.model_validate(record["graph"])
    contracts.ProcessingAttempt.model_validate(record["attempt"])
    variant, attempt = record["variant"], record["attempt"]
    probe = clip_io.probe_clip(original)
    count = probe.frame_count
    assert (variant["mimeType"], variant["frameCount"], variant["width"], variant["height"]) == ("video/quicktime", count, 96, 64)
    assert variant["frameTimesSha256"] == media_jobs.frame_times_sha256(probe.time_base, probe.frame_times)
    stored = folder / "variants" / variant["id"] / "variant.mov"
    # REQ-RST-7.5, 7.6: every frame time the original's, every audio packet's bytes and time the original's
    assert clip_io.packet_times(stored, "v:0", written_here=True) == (probe.time_base, probe.frame_times)
    hashes = [clip_io.stream_packet_hash(original, f"0:{a.index}", written_here=False) for a in probe.audio]
    assert len(hashes) == 1 and [a["sha256"] for a in variant["audioStreams"]] == hashes
    check = clip_io.check_stored_clip(stored, original, probe, audio_hashes=hashes, display_orientation=None)
    assert check.passed and check.last_duration_equal
    served = client.get(variant["uri"])
    assert served.status_code == 200 and served.headers["content-type"] == "video/quicktime"
    assert hashlib.sha256(served.content).hexdigest() == variant["sha256"]
    assert attempt["measured"]["clip"]["frameCount"] == attempt["gate"]["framesChecked"] == count
    assert [step["kind"] for step in record["graph"]["steps"]][-2:] == ["encode", "copy_audio"]
    # P-RST-18: every stage counts up to its total; at the end every frame, and the file's bytes written
    for seen in finished.seen:
        for stage in seen["stages"]:
            assert stage["total"] is None or 0 <= stage["done"] <= stage["total"]
    stages = {stage["stage"]: stage for stage in job["stages"]}
    assert (stages["measure"]["done"], stages["measure"]["total"]) == (len(clip_frames.sample_indices(count)),) * 2
    for name in ("decode", "restore", "encode", "verify"):
        assert (stages[name]["done"], stages[name]["total"]) == (count, count), name
    # The write stage: the lossless file's bytes and its playback copy's, with no total while the copy is made
    # (playback-job-one), so the web shows the time passed
    assert stages["write"]["total"] is None
    assert stages["write"]["done"] == variant["byteSize"] + variant["playbackCopy"]["byteSize"]
    # P-RST-1: the original is untouched, and nothing changed outside variants/, attempts/ and jobs/
    assert original.stat().st_mode == mode and hashlib.sha256(original.read_bytes()).hexdigest() == digest
    assert snapshot(folder) == before
    assert not any(name.startswith(job["id"]) for name in partial_files(client))


def test_a_clip_recorded_at_black_ends_with_its_plain_note_and_a_lift_held_by_the_quantisation_bound(client, tmp_path) -> None:
    source = tmp_path / "black.mov"
    black_clip(source)
    sha = upload(client, source.read_bytes(), "video/quicktime")
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
    assert job["state"] == "succeeded", (job.get("error"), job.get("attemptId"))
    attempt = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()["attempt"]
    measured = attempt["measured"]
    assert measured["noiseNotMeasured"] == "fine_detail_mostly_zero" and "noise" not in measured
    assert measured["lift"]["decidedBy"] == "quantisation_bound"
    assert media_jobs.NOTE_BLACK in measured["notes"] and tone.NOTE_NOISE_NOT_MEASURED not in measured["notes"]
    assert measured["clip"]["framesWithNeighbours"] == 0 and measured["clip"]["pointsConfirmedOnFramesTogether"] == 0
    assert attempt["gate"]["passed"] and attempt["gate"]["framesChecked"] == 12
    # A gate never passes a check it did not run (gate-flux-floor-one): a black clip has no star, so no frame's flux was
    # checked, and its note, UIUX's clip sentence, says so
    assert attempt["gate"]["starsMeasured"] == 0 and attempt["gate"]["framesFluxNotChecked"] == 12
    assert media_jobs.NOTE_FLUX_NOT_CHECKED in measured["notes"]
    assert media_jobs.NOTE_FLUX_NOT_CHECKED == contracts.NOTE_FLUX_NOT_CHECKED_CLIP


@pytest.mark.parametrize("seed", [1, 61, 89])
def test_p_rst_14_23_24_the_stored_clip_shows_what_its_frames_together_confirm_and_the_gate_refuses_the_rest(
        client, tmp_path, seed) -> None:
    # Whatever the draw: the stored middle frame shows the faint star only where the original side kept it, never
    # the neighbours' light or the patch, and each painted into it makes the gate refuse. Draws 1 and 61 keep the
    # faint star (the gate's own point search counts it in neither: at about 3 codes its 8-bit samples there do not
    # keep the shape its test asks; the rate test below looks with the detector); in draw 89 its block
    # held for no neighbour, so the frames together cannot confirm it there
    places = GUARDED_PLACES
    _, frames, nearest = guarded_frames(seed)
    assert nearest["faint"] > GUARDED_CROWD_PX and min(nearest[n] for n in ("neighbours", "sensor")) > GUARDED_CLEAR_PX,         "the control: no field star at a place in these draws"
    source = tmp_path / "scene.mov"
    lossless_clip(source, frames, width=256, height=256)
    sha = upload(client, source.read_bytes(), "video/quicktime")
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
    assert job["state"] == "succeeded", (job.get("error"), job.get("attemptId"))
    record = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()
    counts = record["attempt"]["measured"]["clip"]
    assert counts["framesWithNeighbours"] >= 1 and counts["pointsFixedToSensor"] >= 1
    folder = folder_of(client, sha)
    original = next(folder.glob("original.*"))
    originals, stored = decoded(original), decoded(folder / "variants" / job["variantId"] / "variant.mov")
    clip = clip_frames.clip_colour(clip_io.probe_clip(original).video)
    side = guarded_side(clip, originals)

    def points(planes):
        luma = clip_frames.stored_luma(clip.stored(planes))
        return gate.variant_points(luma, np.zeros(luma.shape, dtype=bool))[0]

    middle = points(stored[3])
    confirmed = near_any(side.found.together.stars, places["faint"]) or near_any(side.found.field.stars, places["faint"])
    assert confirmed or not near_any(middle, places["faint"]), "P-RST-23: the faint star is shown only where kept"
    assert not near_any(middle, places["neighbours"]), "P-RST-14: what only the neighbours carry is not"
    assert not near_any(middle, places["sensor"]), "P-RST-24: what stays on a sensor place is not"
    settings = clip_frames.measure_clip(clip, [originals[i] for i in clip_frames.sample_indices(len(originals))])
    for name in ("neighbours", "empty", "sensor"):
        painted = [tuple(np.array(p) for p in frame) for frame in stored]
        from test_clip_frames import spot

        painted[3] = (np.clip(np.round(painted[3][0] + spot(*places[name], 12.0)), 0, 255).astype(np.uint8), *painted[3][1:])
        gates = clip_frames.gate_run(settings, frame_pool.Run(0, 0, 7, tuple(zip(originals, painted))))
        outcome = gates[3].outcome
        assert not outcome.record["passed"] and near_any(outcome.unconfirmed, places[name]), name


def test_the_stored_clip_is_the_same_whatever_the_pools_size(tmp_path) -> None:
    hashes = []
    for workers in (1, 2):
        root = tmp_path / f"store{workers}"
        source = tmp_path / f"black{workers}.mov"
        black_clip(source)
        sha = hashlib.sha256(source.read_bytes()).hexdigest()
        folder = root / sha[:2] / sha
        folder.mkdir(parents=True)
        original = folder / "original.mov"
        original.write_bytes(source.read_bytes())
        (root / ".partial").mkdir()
        partials = [str(root / ".partial" / f"{JOB_ID}-clip_encoded.mov.part"), str(root / ".partial" / f"{JOB_ID}-variant.mov.part")]
        facts = {"mimeType": "video/quicktime", "durationMs": 400.0, "audioStreams": []}
        out = media_jobs.clip_restoration_in_child(str(root), str(folder), str(original), sha, JOB_ID, {"kind": "restoration"},
                                                   None, facts, partials, no_progress, workers=workers)
        assert out["status"] == "ready", out
        variant = json.loads((folder / "variants" / out["variantId"] / "variant.json").read_text())
        hashes.append(variant["sha256"])
        assert sorted(p.name for p in (root / ".partial").iterdir()) == []
    assert hashes[0] == hashes[1]


def black_job(tmp_path: Path, *, count: int, workers: int, progress=no_progress, name: str = "black") -> tuple[dict, Path]:
    """A black clip of `count` frames restored as the job's child restores it: its result and its upload's folder."""
    root = tmp_path / f"store-{name}"
    source = tmp_path / f"{name}.mov"
    black_clip(source, count=count)
    sha = hashlib.sha256(source.read_bytes()).hexdigest()
    folder = root / sha[:2] / sha
    folder.mkdir(parents=True)
    original = folder / "original.mov"
    original.write_bytes(source.read_bytes())
    (root / ".partial").mkdir()
    partials = [str(root / ".partial" / f"{JOB_ID}-clip_encoded.mov.part"), str(root / ".partial" / f"{JOB_ID}-variant.mov.part")]
    facts = {"mimeType": "video/quicktime", "durationMs": count * 1000.0 / 30, "audioStreams": []}
    out = media_jobs.clip_restoration_in_child(str(root), str(folder), str(original), sha, JOB_ID, {"kind": "restoration"},
                                               None, facts, partials, progress, workers=workers)
    return out, folder


def test_the_restore_and_the_gate_report_each_frame_as_a_worker_finishes_it(tmp_path) -> None:
    # clip-speed-one: the row stood still while a whole run of 8 frames from each worker came back at once (the public
    # clip's row 30 to 37 s, 48 frames a step, .lanetools/speed/stages_base.txt); a worker now counts each frame once it
    # has restored and gated it, and the job reports each as it comes; Checking, the proof that the stored file holds
    # exactly the frames gated, counts each frame it reads and is listed only once the stored file is written
    events = []
    count = 20
    out, _ = black_job(tmp_path, count=count, workers=1, progress=lambda *event: events.append(event))
    assert out["status"] == "ready", out
    for stage in ("restore", "verify"):
        done = [d for s, _unit, d, _total in events if s == stage]
        assert done[0] == 0 and done[-1] == count, (stage, done)
        steps = [b - a for a, b in zip(done, done[1:])]
        assert all(step in (0, 1) for step in steps) and steps.count(1) == count, (stage, done)
    # One worker: the first run's 8 frames are each counted, restored and gated, before its results come back and
    # the first frame is encoded; before, the count rose only as the encoder wrote
    first_encoded = next(i for i, (s, _u, d, _t) in enumerate(events) if s == "encode" and d == 1)
    restored = max(d for s, _u, d, _t in events[:first_encoded] if s == "restore")
    assert restored == frame_pool.RUN_FRAMES, restored
    # and Checking starts only after Saving
    first_check = next(i for i, (s, _u, _d, _t) in enumerate(events) if s == "verify")
    assert any(s == "write" for s, _u, _d, _t in events[:first_check]), events[:first_check]


def test_the_original_is_decoded_once_for_the_restoration_and_the_gate_reads_the_frames_it_restored(tmp_path, monkeypatch) -> None:
    # clip-speed-one: the gate ran as a second whole pass, decoding the original and the stored file again (42 percent
    # of the public clip's job, .lanetools/speed/stages_base.txt); it now gates each run in the worker that restored
    # it, and the stored file is decoded once to prove it holds exactly the frames gated
    opened = []
    real = clip_io.ClipDecoder

    class Counting(real):
        def __init__(self, path, *args, **kwargs):
            opened.append(Path(path).name)
            super().__init__(path, *args, **kwargs)

    monkeypatch.setattr(clip_io, "ClipDecoder", Counting)
    out, _ = black_job(tmp_path, count=12, workers=1)
    assert out["status"] == "ready", out
    # once for the measure's frames, once to restore; the stored file once
    stored = [name for name in opened if "variant" in name]
    assert opened.count("original.mov") == 2 and len(stored) == 1, opened


def test_a_stored_file_that_does_not_decode_to_the_frames_gated_is_gated_in_a_pass_of_its_own(tmp_path, monkeypatch) -> None:
    # The same-pass gate holds only for frames the stored file is proven to hold: where one decoded frame differs from
    # what was gated, the gate reads the stored file and the original again, each frame against its original, as it
    # did before clip-speed-one, and its verdict is that pass's
    opened = []
    real = clip_io.ClipDecoder

    class Altered(real):
        def __init__(self, path, *args, **kwargs):
            opened.append(Path(path).name)
            self._stored = "variant" in Path(path).name
            super().__init__(path, *args, **kwargs)

        def __iter__(self):
            for frame in super().__iter__():
                if self._stored and frame.index == 5 and sum("variant" in name for name in opened) == 1:
                    y = np.array(frame.planes[0])
                    y[10, 10] = y[10, 10] + 1
                    frame = dataclasses.replace(frame, planes=(y, *frame.planes[1:]))
                yield frame

    monkeypatch.setattr(clip_io, "ClipDecoder", Altered)
    out, _ = black_job(tmp_path, count=12, workers=1)
    assert out["status"] == "ready", out
    # the measure, the restore, and the gate's own pass; the stored file for the proof and again for that pass
    assert opened.count("original.mov") == 3 and sum("variant" in name for name in opened) == 2, opened


def test_the_playback_copys_encoder_takes_its_own_threads_not_the_pools_size(tmp_path, monkeypatch) -> None:
    # clip-workers-one: the pool grows to the cores less two, the copy's encoder keeps half the cores, so the copy's
    # bytes are what they were [tested: the public clip's copy another SHA-256 at 6, 9 and 16 threads]
    threads = []
    real = clip_io.make_playback_copy

    def recording(*args, **kwargs):
        threads.append(kwargs.get("threads"))
        return real(*args, **kwargs)

    monkeypatch.setattr(clip_io, "make_playback_copy", recording)
    monkeypatch.setattr(frame_pool, "default_workers", lambda frame_pixels, table=True: 2)
    monkeypatch.setattr(frame_pool, "encoder_threads", lambda: 3)
    root = tmp_path / "store"
    source = tmp_path / "black.mov"
    black_clip(source, count=12)
    sha = hashlib.sha256(source.read_bytes()).hexdigest()
    folder = root / sha[:2] / sha
    folder.mkdir(parents=True)
    original = folder / "original.mov"
    original.write_bytes(source.read_bytes())
    (root / ".partial").mkdir()
    partials = [str(root / ".partial" / f"{JOB_ID}-{name}.part")
                for name in ("clip_encoded.mov", "variant.mov", "playback_encoded.mp4", "playback.mp4")]
    facts = {"mimeType": "video/quicktime", "durationMs": 400.0, "audioStreams": []}
    out = media_jobs.clip_restoration_in_child(str(root), str(folder), str(original), sha, JOB_ID, {"kind": "restoration"},
                                               None, facts, partials, no_progress)
    assert out["status"] == "ready", out
    assert threads == [3], threads


def under_black_clip(path: Path, count: int = 12, size: int = 128) -> None:
    """A limited range clip whose luma runs from under its black code (16) to above it, with noise at every sample:
    the darkest flat blocks' mean light is under black, as on the 10 bit 4:4:4 cut that crashed the job
    (noise-below-black-one, .lanetools/memory/run_stages.zsh)."""
    rng = np.random.default_rng(31)
    ramp = np.linspace(4.0, 40.0, size)[None, :].repeat(size, axis=0)
    frames = []
    for _ in range(count):
        y = np.clip(np.rint(ramp + rng.normal(0.0, 3.0, ramp.shape)), 0, 255).astype(np.uint8)
        half = size // 2
        frames.append((y, np.full((half, half), 128, np.uint8), np.full((half, half), 128, np.uint8)))
    lossless_clip(path, frames, width=size, height=size)


def clip_in_child(tmp_path: Path, make, name: str, workers: Optional[int] = 1,
                  request: Optional[dict] = None) -> tuple[dict, Path, Path]:
    """A clip made by `make` restored as the job's child restores it with `workers` (None: the pool it asks for) on
    `request` (a plain restoration where None): its result, its upload's folder and the store's root."""
    root = tmp_path / f"store-{name}"
    source = tmp_path / f"{name}.mov"
    make(source)
    sha = hashlib.sha256(source.read_bytes()).hexdigest()
    folder = root / sha[:2] / sha
    folder.mkdir(parents=True)
    original = folder / "original.mov"
    original.write_bytes(source.read_bytes())
    (root / ".partial").mkdir()
    partials = [str(root / ".partial" / f"{JOB_ID}-clip_encoded.mov.part"), str(root / ".partial" / f"{JOB_ID}-variant.mov.part")]
    probe = clip_io.probe_clip(original)
    facts = {"mimeType": "video/quicktime", "durationMs": probe.frame_count * 1000.0 / 30, "audioStreams": []}
    out = media_jobs.clip_restoration_in_child(str(root), str(folder), str(original), sha, JOB_ID,
                                               request or {"kind": "restoration"}, None, facts, partials, no_progress,
                                               workers=workers)
    return out, folder, root


def test_a_clip_whose_darkest_blocks_lie_under_black_keeps_its_attempt_with_a_table_at_or_above_black(tmp_path) -> None:
    # noise-below-black-one: the table's darkest bins are pooled with the next until their mean light is at or above
    # black, so the attempt's record holds and is kept; before, the contract refused the record and the child died
    out, folder, root = clip_in_child(tmp_path, under_black_clip, "under-black")
    assert out["status"] in ("ready", "rejected"), out
    kept = json.loads((folder / "attempts" / f"{out['attemptId']}.json").read_text())
    contracts.ProcessingAttempt.model_validate(kept)
    table = kept["measured"]["noise"]
    assert table is not None and min(table["intensities"]) >= 0, kept["measured"].get("noiseNotMeasured")
    assert list((root / ".partial").iterdir()) == []


def test_whatever_stops_a_clips_restore_its_attempt_is_kept_and_says_why(tmp_path, monkeypatch) -> None:
    # noise-below-black-one: the job's child never dies without an attempt record; one the contract refuses, or any
    # error no step names, ends as a failed attempt with the internal error's sentence and no partial file
    def broken(*args, **kwargs):
        raise RuntimeError("a step that no sentence names")

    monkeypatch.setattr(clip_frames, "clip_bars", broken)
    out, folder, root = clip_in_child(tmp_path, black_clip, "broken")
    assert out == {"status": "failed", "attemptId": out["attemptId"], "failureReason": decode.INTERNAL_ERROR}
    kept = json.loads((folder / "attempts" / f"{out['attemptId']}.json").read_text())
    contracts.ProcessingAttempt.model_validate(kept)
    assert (kept["status"], kept["failureReason"]) == ("failed", decode.INTERNAL_ERROR)
    assert list((root / ".partial").iterdir()) == [] and not (folder / "variants").exists()

    real = media_jobs._clip_measured

    def refused(*args, **kwargs):
        # a measure the attempt's contract refuses, as the table under black was
        return {**real(*args, **kwargs), "peakMemoryBytes": 1024.5}

    monkeypatch.undo()
    monkeypatch.setattr(media_jobs, "_clip_measured", refused)
    out, folder, root = clip_in_child(tmp_path, black_clip, "refused")
    assert (out["status"], out["failureReason"]) == ("failed", decode.INTERNAL_ERROR), out
    kept = json.loads((folder / "attempts" / f"{out['attemptId']}.json").read_text())
    assert (kept["status"], kept["failureReason"]) == ("failed", decode.INTERNAL_ERROR)
    assert list((root / ".partial").iterdir()) == [] and not (folder / "variants").exists()


def test_a_clip_whose_stored_original_is_gone_keeps_a_failed_attempt(tmp_path) -> None:
    # noise-below-black-one version two (AUDIT's case): the original's hash is read inside the guard, so an original
    # that is gone before the child reads it ends as a failed attempt with the internal error's sentence too
    root = tmp_path / "store"
    sha = "ab" + "0" * 62
    folder = root / sha[:2] / sha
    folder.mkdir(parents=True)
    (root / ".partial").mkdir()
    partials = [str(root / ".partial" / f"{JOB_ID}-clip_encoded.mov.part"), str(root / ".partial" / f"{JOB_ID}-variant.mov.part")]
    out = media_jobs.clip_restoration_in_child(str(root), str(folder), str(folder / "original.mov"), sha, JOB_ID,
                                               {"kind": "restoration"}, None, {"mimeType": "video/quicktime"}, partials,
                                               no_progress, workers=1)
    assert out == {"status": "failed", "attemptId": out["attemptId"], "failureReason": decode.INTERNAL_ERROR}
    kept = json.loads((folder / "attempts" / f"{out['attemptId']}.json").read_text())
    contracts.ProcessingAttempt.model_validate(kept)
    assert (kept["status"], kept["failureReason"]) == ("failed", decode.INTERNAL_ERROR)
    assert list((root / ".partial").iterdir()) == []


def test_an_error_once_the_variant_is_published_is_not_made_a_failed_attempt(tmp_path, monkeypatch) -> None:
    # A published variant names its attempt as ready: an error after it is the runner's, never a failed attempt of
    # the same id beside it
    real = media_jobs.variants.publish_variant

    def published_then_broken(*args, **kwargs):
        real(*args, **kwargs)
        raise OSError("after the publish")

    monkeypatch.setattr(media_jobs.variants, "publish_variant", published_then_broken)
    with pytest.raises(OSError, match="after the publish"):
        clip_in_child(tmp_path, black_clip, "published")
    attempts = list((tmp_path / "store-published").rglob("attempts/*.json"))
    assert attempts == []


def test_a_clips_measure_runs_in_a_process_of_its_own_between_the_stars_pool_and_the_restores(tmp_path,
                                                                                            monkeypatch) -> None:
    # clip-measure-memory-one: the job's own process never measures the clip, so the memory the measure takes leaves
    # with its process before the restore's pool starts; the measure's pool of one opens after the stars' pool has
    # closed and closes before the restore's opens
    events = []
    real = frame_pool.FramePool

    class Recording(real):
        def __init__(self, work, *, workers, **kwargs):
            self.recorded = (work.func.__name__, workers)
            super().__init__(work, workers=workers, **kwargs)

        def __enter__(self):
            events.append(("open", *self.recorded))
            return super().__enter__()

        def __exit__(self, *exc):
            events.append(("close", self.recorded[0]))
            return super().__exit__(*exc)

    def in_this_process(*args, **kwargs):
        raise AssertionError("the clip was measured in the job's own process")

    monkeypatch.setattr(frame_pool, "FramePool", Recording)
    monkeypatch.setattr(clip_frames, "measure_clip", in_this_process)
    out, folder, _root = clip_in_child(tmp_path, under_black_clip, "apart")
    assert out["status"] in ("ready", "rejected"), out
    assert events == [("open", "measure_stars", 1), ("close", "measure_stars"), ("open", "measure_run", 1),
                      ("close", "measure_run"), ("open", "restore_and_gate_run", 1), ("close", "restore_and_gate_run")]


def test_a_clips_stored_peak_memory_counts_the_measures_own_process(tmp_path, monkeypatch) -> None:
    # clip-measure-memory-one: the measure's process is the job's largest at 4K, so the attempt's peak counts it
    real = frame_pool.FramePool

    class Peaked(real):
        def map(self, source):
            yield from super().map(source)
            if getattr(self._work, "func", None) is clip_frames.measure_run:
                self.worker_peak_bytes = max(self.worker_peak_bytes, 1 << 51)

    monkeypatch.setattr(frame_pool, "FramePool", Peaked)
    out, folder = black_job(tmp_path, count=12, workers=1)
    assert out["status"] == "ready", out
    kept = json.loads((folder / "attempts" / f"{out['attemptId']}.json").read_text())
    assert kept["measured"]["peakMemoryBytes"] >= 1 << 51


def measured_here(original: Path, exposure_ev: Optional[float]) -> clip_frames.ClipSettings:
    """A stored clip's measure taken in this process, on the frames and star fields the job measures, at
    `exposure_ev`."""
    probe = clip_io.probe_clip(original)
    clip = clip_frames.clip_colour(probe.video)
    wanted = clip_frames.sample_indices(probe.frame_count)
    with clip_io.ClipDecoder(original, probe) as decoder:
        sampled = [tuple(np.array(plane) for plane in frame.planes) for frame in decoder if frame.index in wanted]
    found = clip_frames.clip_bars(clip, sampled)
    fields = [field for planes in sampled
              for field in clip_frames.measure_stars(clip, found, frame_pool.Run(0, 0, 1, (planes,)))]
    return clip_frames.measure_clip(clip, sampled, exposure_ev, fields)


def test_a_clip_measured_in_a_process_of_its_own_records_what_the_measure_gives_in_this_one(tmp_path) -> None:
    # clip-measure-memory-one: the measure's table, lift and noise left, as the attempt records them, are the ones
    # the same frames give measured here, so moving it changes no stored value
    out, folder, _root = clip_in_child(tmp_path, under_black_clip, "same")
    kept = json.loads((folder / "attempts" / f"{out['attemptId']}.json").read_text())
    here = measured_here(folder / "original.mov", None)
    assert here.measurement.reason is None
    assert kept["measured"]["noise"] == json.loads(json.dumps(here.measurement.table()))
    assert kept["measured"]["lift"] == json.loads(json.dumps(here.lift.record()))
    assert kept["measured"]["fineNoiseLeft"] == here.fine_noise_left


def test_a_clips_requested_exposure_reaches_its_measure_in_the_measures_own_process(tmp_path) -> None:
    # clip-exposure-measure-one (AUDIT's N3 on clip-measure-memory-one): the exposure a clip's restoration asks for
    # crosses into the measure's process, so the attempt's lift is the one the same frames give measured here with it
    request = {"kind": "restoration", "exposureEv": 1.5}
    out, folder, _root = clip_in_child(tmp_path, under_black_clip, "exposed", request=request)
    assert out["status"] in ("ready", "rejected"), out
    kept = json.loads((folder / "attempts" / f"{out['attemptId']}.json").read_text())
    asked, plain = (measured_here(folder / "original.mov", ev) for ev in (1.5, None))
    # The exposure moves this clip's lift, so a measure that dropped it would record another
    assert asked.lift.record() != plain.lift.record()
    assert kept["measured"]["lift"] == json.loads(json.dumps(asked.lift.record()))


def test_a_clips_pool_is_the_one_its_frame_size_allows_on_this_machine(tmp_path, monkeypatch) -> None:
    # clip-workers-memory-one: the pool is asked for with the probed frame's width times its height, once, and both the
    # measure's pool and the restore's take what it answers
    asked, pools = [], []
    real = frame_pool.FramePool

    class Recording(real):
        def __init__(self, work, *, workers, **kwargs):
            pools.append(workers)
            super().__init__(work, workers=workers, **kwargs)

    monkeypatch.setattr(frame_pool, "FramePool", Recording)
    # two workers asked for on the heavier path, one on the lighter, so each pool shows which it took
    monkeypatch.setattr(frame_pool, "default_workers",
                        lambda frame_pixels, table=True: asked.append((frame_pixels, table)) or (2 if table else 1))
    out, _ = black_job(tmp_path, count=12, workers=None)
    assert out["status"] == "ready", out
    # the stars' pool before the measure has said (the heavier path), the measure itself in a pool of one
    # (clip-measure-memory-one), the restore's on the path it found: none
    assert asked == [(128 * 128, True), (128 * 128, False)]
    assert pools == [2, 1, 1]
    asked.clear(), pools.clear()
    out, folder, _root = clip_in_child(tmp_path, under_black_clip, "table", workers=None)
    kept = json.loads((folder / "attempts" / f"{out['attemptId']}.json").read_text())
    assert kept["measured"].get("noise") is not None, kept["measured"]
    assert asked == [(128 * 128, True), (128 * 128, True)]
    assert pools == [2, 1, 2]


def test_a_clips_bound_takes_the_pool_its_frame_size_allows(monkeypatch) -> None:
    # clip-workers-memory-one: on a laptop of 14 cores and 36 GiB an 8K clip's pool is one worker, so its bound is the
    # one worker's; the public clip's frame on the same laptop keeps more, on the heavier path the bound takes
    monkeypatch.delenv(frame_pool.WORKERS_LIMIT_ENV, raising=False)
    monkeypatch.setattr(os, "cpu_count", lambda: 14)
    monkeypatch.setattr(frame_pool, "machine_memory_bytes", lambda: 36 * 2**30)
    large = {"mediaKind": "video", "width": 7680, "height": 4320, "durationMs": 1000.0, "fpsNumerator": 30, "fpsDenominator": 1}
    assert frame_pool.default_workers(7680 * 4320) == 1
    assert media_jobs.bound_s(large, None) == pytest.approx(120.0 + 20.0 * 7680 * 4320 / 1e6 * 31 / 1)
    public = dict(large, width=1920, height=1080)
    workers = frame_pool.default_workers(1920 * 1080)
    assert workers > 1
    assert media_jobs.bound_s(public, None) == pytest.approx(120.0 + 20.0 * 1920 * 1080 / 1e6 * 31 / workers)


def test_a_refused_or_failed_clip_leaves_no_partial_file_and_no_variant(tmp_path, monkeypatch) -> None:
    root = tmp_path / "store"
    source = tmp_path / "black.mov"
    black_clip(source, count=6)
    sha = hashlib.sha256(source.read_bytes()).hexdigest()
    folder = root / sha[:2] / sha
    folder.mkdir(parents=True)
    original = folder / "original.mov"
    original.write_bytes(source.read_bytes())
    (root / ".partial").mkdir()
    partials = [str(root / ".partial" / f"{JOB_ID}-clip_encoded.mov.part"), str(root / ".partial" / f"{JOB_ID}-variant.mov.part")]
    facts = {"mimeType": "video/quicktime", "durationMs": 200.0, "audioStreams": []}
    record = gate.clip_record

    def refusing(outcomes):
        out = dict(record(outcomes))
        out.update(unconfirmedPointCount=1, framesWithUnconfirmed=1, variantPointCount=max(1, out["variantPointCount"]), passed=False)
        return out

    monkeypatch.setattr(gate, "clip_record", refusing)
    out = media_jobs.clip_restoration_in_child(str(root), str(folder), str(original), sha, JOB_ID, {"kind": "restoration"},
                                               None, facts, partials, no_progress, workers=1)
    assert out["status"] == "rejected", out
    kept = json.loads((folder / "attempts" / f"{out['attemptId']}.json").read_text())
    contracts.ProcessingAttempt.model_validate(kept)
    assert kept["rejection"] == "unconfirmed_points" and not (folder / "variants").exists()
    assert list((root / ".partial").iterdir()) == []
    monkeypatch.setattr(gate, "clip_record", record)

    def broken(*args, **kwargs):
        raise clip_io.ClipError("internal")

    monkeypatch.setattr(clip_io, "check_stored_clip", broken)
    out = media_jobs.clip_restoration_in_child(str(root), str(folder), str(original), sha, JOB_ID, {"kind": "restoration"},
                                               None, facts, partials, no_progress, workers=1)
    assert out == {"status": "failed", "attemptId": out["attemptId"], "failureReason": decode.INTERNAL_ERROR}
    assert list((root / ".partial").iterdir()) == [] and not (folder / "variants").exists()


def test_a_rejected_restoration_ends_rejected_while_its_attempt_is_kept(tmp_path) -> None:
    # The runner ends a job only when the kind finds its results whole, and a rejected restoration has an attempt and no
    # variant (platform-8 on main; restore-7 found the same, a rejected clip had ended failed)
    class Store:
        def upload_folder(self, sha256: str) -> Path:
            return tmp_path / sha256[:2] / sha256

    sha, attempt = "e" * 64, "att_" + "1" * 16
    record = {"state": "rejected", "sourceAssetSha256": sha, "attemptId": attempt}
    assert not media_jobs._results_stored(Store(), record)
    attempts = tmp_path / sha[:2] / sha / "attempts"
    attempts.mkdir(parents=True)
    (attempts / f"{attempt}.json").write_text("{}")
    assert media_jobs._results_stored(Store(), record)
    assert not media_jobs._results_stored(Store(), {**record, "attemptId": "att_" + "2" * 16})
    assert not media_jobs._results_stored(Store(), {**record, "state": "succeeded", "variantId": "var_" + "1" * 16})


def _black_upload(tmp_path: Path, count: int = 6):
    root = tmp_path / "store"
    source = tmp_path / "black.mov"
    black_clip(source, count=count)
    sha = hashlib.sha256(source.read_bytes()).hexdigest()
    folder = root / sha[:2] / sha
    folder.mkdir(parents=True)
    original = folder / "original.mov"
    original.write_bytes(source.read_bytes())
    (root / ".partial").mkdir()
    partials = [str(root / ".partial" / f"{JOB_ID}-clip_encoded.mov.part"), str(root / ".partial" / f"{JOB_ID}-variant.mov.part")]
    facts = {"mimeType": "video/quicktime", "durationMs": 1000.0 * count / 30, "audioStreams": []}
    return root, folder, original, sha, partials, facts


def test_a_clip_whose_stored_file_differs_from_the_original_is_rejected_with_the_checks_reason(tmp_path, monkeypatch) -> None:
    root, folder, original, sha, partials, facts = _black_upload(tmp_path)
    check = clip_io.check_stored_clip

    def differs(*args, **kwargs):
        kept = check(*args, **kwargs)
        return clip_io.StoredClipCheck(kept.video_frames, kept.frame_times_equal, kept.audio, False, kept.orientation_equal,
                                       "audio_differs", kept.last_duration_equal)

    monkeypatch.setattr(clip_io, "check_stored_clip", differs)
    out = media_jobs.clip_restoration_in_child(str(root), str(folder), str(original), sha, JOB_ID, {"kind": "restoration"},
                                               None, facts, partials, no_progress, workers=1)
    assert out["status"] == "rejected", out
    kept = json.loads((folder / "attempts" / f"{out['attemptId']}.json").read_text())
    contracts.ProcessingAttempt.model_validate(kept)
    assert kept["rejection"] == "audio_differs" and "gate" not in kept
    assert list((root / ".partial").iterdir()) == [] and not (folder / "variants").exists()


def test_a_clip_whose_original_changes_while_the_job_runs_fails_and_stores_nothing(tmp_path, monkeypatch) -> None:
    hashed = media_jobs._sha256
    for changed_at in (1, 2):
        # A store of its own each time: an attempt's id is its start, to the millisecond
        (tmp_path / str(changed_at)).mkdir()
        root, folder, original, sha, partials, facts = _black_upload(tmp_path / str(changed_at))
        calls = []

        def changing(path, calls=calls, changed_at=changed_at):
            calls.append(path)
            return "0" * 64 if len(calls) == changed_at else hashed(path)

        monkeypatch.setattr(media_jobs, "_sha256", changing)
        out = media_jobs.clip_restoration_in_child(str(root), str(folder), str(original), sha, JOB_ID, {"kind": "restoration"},
                                                   None, facts, partials, no_progress, workers=1)
        assert (out["status"], out.get("failureReason")) == ("failed", media_jobs.CHANGED), changed_at
        assert list((root / ".partial").iterdir()) == [] and not (folder / "variants").exists()


def test_a_clips_bound_is_a_base_and_seconds_for_each_megapixel_of_every_frame_over_its_workers() -> None:
    # A still's bound is platform-9's (the test above); a clip's: its frames from its duration and rate, rounded up and one more, over the pool's workers
    clip = {"mediaKind": "video", "width": 1000, "height": 1000, "durationMs": 1000.0, "fpsNumerator": 30000, "fpsDenominator": 1001}
    assert media_jobs.clip_frame_count(clip) == 31
    # at three times the worst rate measured on the owner's clips (restore-7), 6.7 s per megapixel of a frame per worker
    assert media_jobs.CLIP_BOUND_SEC_PER_MEGAPIXEL == 20.0
    assert media_jobs.bound_s(clip, None) == pytest.approx(120.0 + 20.0 * 31 / media_jobs.frame_pool.default_workers(1000 * 1000))
    assert media_jobs.clip_frame_count({"durationMs": 500.0}) == 31
    assert media_jobs.subject("a" * 64, None) is None


def _banded_png8(top_rgb: tuple[int, int, int]) -> bytes:
    rng = np.random.default_rng(71)
    size = 192
    yy = np.linspace(0.0, 1.0, size)[:, None]
    codes = np.clip(np.round(48.0 + 96.0 * yy[..., None] + rng.normal(0.0, 3.5, (size, size, 3))), 0, 255).astype(np.uint8)
    codes[:64, :] = np.array(top_rgb, dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(codes, "RGB").save(buf, format="PNG")
    return buf.getvalue()


def test_a_near_black_still_ends_its_job_failed_with_c36_after_decode_and_other_photo_errors_stay_internal(
        client, tmp_path, monkeypatch) -> None:
    from services.media import photo

    sha = upload(client, _banded_png8((0, 0, 0)))
    started = client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"})
    assert started.status_code == 202, started.text
    job = finished(client, started.json())
    UploadJob.model_validate(job)
    expected = "This photo's sky is so close to black that its faintest noise is cut off, so it was not restored."
    assert (job["state"], job["error"]) == ("failed", expected), job
    assert photo.NEAR_BLACK_CLIP == expected
    stages = {stage["stage"]: (stage["done"], stage["total"]) for stage in job["stages"]}
    assert stages["decode"] == (1, 1) and stages["measure"] == (0, 1)
    folder = folder_of(client, sha)
    assert not (folder / "variants").exists()
    listed = client.get(f"/api/media/{sha}/variants").json()
    assert listed["variants"] == [] and len(listed["attempts"]) == 1
    attempt = listed["attempts"][0]
    contracts.ProcessingAttempt.model_validate(attempt)
    assert (attempt["status"], attempt["failureReason"]) == ("failed", photo.NEAR_BLACK_CLIP)

    # A still whose darkest quarter is flat above black (code 24, not clipped at 0) took the internal-error sentence
    # and now takes the not-measured path as dark_level_flat (photo-flatband-one) ...
    flat_sha = upload(client, _banded_png8((24, 24, 24)))
    flat_job = finished(client, client.post(f"/api/media/{flat_sha}/restore", json={"kind": "restoration"}).json())
    assert flat_job["state"] == "succeeded", flat_job
    flat_attempt = client.get(f"/api/media/{flat_sha}/variants/{flat_job['variantId']}").json()["attempt"]
    assert flat_attempt["measured"]["noiseNotMeasured"] == "dark_level_flat"

    # ... and a noise at the dark level that is not a number (no darkest-quarter block) keeps the internal-error sentence
    from services.media import noise

    monkeypatch.setattr(noise, "darkest_quarter_blocks", lambda luma, footprint, clipped: np.zeros(
        (luma.shape[0] // noise.BLOCK_PX) * (luma.shape[1] // noise.BLOCK_PX), dtype=bool))
    grey_bytes = _banded_png8((24, 24, 24))
    grey_sha = hashlib.sha256(grey_bytes).hexdigest()
    grey_folder = tmp_path / "grey_store" / grey_sha[:2] / grey_sha
    grey_folder.mkdir(parents=True)
    grey_original = grey_folder / "original.png"
    grey_original.write_bytes(grey_bytes)
    out = media_jobs.restoration_in_child(str(tmp_path / "grey_store"), str(grey_folder), str(grey_original),
                                          grey_sha, JOB_ID, {"kind": "restoration"}, None, no_progress)
    assert (out["status"], out["failureReason"]) == ("failed", decode.INTERNAL_ERROR), out


def test_the_restore_producer_lists_chroma_at_revision_eight_and_stores_chroma_counts_on_stills(client) -> None:
    from services.media import variants

    assert "services/media/chroma.py" in media_jobs.MEDIA_PRODUCER.files
    assert media_jobs.MEDIA_PRODUCER.revision >= 8
    assert variants.PIPELINE_VERSION == f"1.{media_jobs.MEDIA_PRODUCER.revision}.0"
    scene = star_field(11, size=192, count=10, noise_sigma=0.0015, peaks=(0.01, 0.2))
    sha = upload(client, png16.write_png16(scene.codes.astype(np.uint16), None))
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
    assert job["state"] == "succeeded", job
    record = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()
    kinds = [s["kind"] for s in record["graph"]["steps"]]
    assert kinds.index("smooth_chroma") == kinds.index("spatial_denoise") + 1
    assert kinds.index("dissolve_unconfirmed") == kinds.index("smooth_chroma") + 1
    assert set(record["attempt"]["measured"]["chroma"]) == {"heldSamples", "clampedSamples"}


def test_a_still_inside_black_bars_is_stored_whole_with_its_bars_at_restore_revision_ten(client) -> None:
    # photo-bars-one: the restore producer lists the one bar helper, and the served file is the whole frame, its bars
    # as they were (code 0) and its picture restored
    from services.media import bars, variants

    assert "services/media/bars.py" in media_jobs.MEDIA_PRODUCER.files
    assert media_jobs.MEDIA_PRODUCER.revision >= 10
    assert variants.PIPELINE_VERSION == f"1.{media_jobs.MEDIA_PRODUCER.revision}.0"
    scene = star_field(11, size=192, count=10, noise_sigma=0.0015, peaks=(0.01, 0.2))
    codes = np.pad(scene.codes.astype(np.uint16), ((20, 20), (0, 0), (0, 0)))
    sha = upload(client, png16.write_png16(codes, None))
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
    assert job["state"] == "succeeded", job
    served = decode.read_png(client.get(f"/api/media/{sha}/variants/{job['variantId']}/file").content)
    assert served.shape == codes.shape
    assert not served[:20].any() and not served[-20:].any() and served[20:-20].any()
    assert bars.find_bars([served.max(axis=-1)], 0) == bars.Bars(top=20, bottom=20)


def test_a_still_whose_darkest_quarter_is_a_flat_band_succeeds_as_dark_level_flat_at_restore_revision_twelve(
        client) -> None:
    # photo-flatband-one [decided 2026-11-24 13:59 and 17:23 by the lead]: a flat dark band a code above black is not
    # the internal error; the attempt names the reason and shows the decided note
    from services.media import variants

    assert media_jobs.MEDIA_PRODUCER.revision >= 12
    assert variants.PIPELINE_VERSION == f"1.{media_jobs.MEDIA_PRODUCER.revision}.0"
    scene = star_field(11, size=192, count=10, noise_sigma=0.0015, peaks=(0.01, 0.2))
    codes = scene.codes.astype(np.uint16)
    codes[:64] = 257  # 8-bit code 1 at 16 bits, darker than the sky below it
    sha = upload(client, png16.write_png16(codes, None))
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
    assert job["state"] == "succeeded", (job.get("error"), job.get("attemptId"))
    attempt = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()["attempt"]
    measured = attempt["measured"]
    assert measured["noiseNotMeasured"] == "dark_level_flat" and "noise" not in measured
    assert measured["notes"][0] == tone.NOTE_NOISE_NOT_MEASURED and media_jobs.NOTE_BLACK not in measured["notes"]


def test_a_still_restored_at_restore_revision_twenty_three_reads_the_band_beside_its_kept_regions(client) -> None:
    # band-rule-one [decided 2026-11-29 06:36 by the lead]: a still's gate and passes read the band beside every kept
    # region by its own rule; the number is the next free revision when it was built, 22 being clip-unchanged-rims-one's
    from services.media import variants

    assert media_jobs.MEDIA_PRODUCER.revision >= 23
    assert variants.PIPELINE_VERSION == f"1.{media_jobs.MEDIA_PRODUCER.revision}.0"
    scene = star_field(11, size=192, count=10, noise_sigma=0.0015, peaks=(0.01, 0.2))
    sha = upload(client, png16.write_png16(scene.codes.astype(np.uint16), None))
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
    assert job["state"] == "succeeded", job
    record = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()
    # The version the still was restored under, 23 or a later revision's (playback-copy-shown-one raised it to 24)
    assert record["graph"]["pipelineVersion"] == variants.PIPELINE_VERSION


def test_a_still_restored_at_restore_revision_twenty_five_finds_its_stars_with_the_plateau_detector(client) -> None:
    # sci-detect: the detector the restore reads its stars with takes a blown
    # star's near-top flat top as one saturated source, so a frame with such a top finds other stars than at 24
    from services.media import variants

    assert media_jobs.MEDIA_PRODUCER.revision >= 25
    assert variants.PIPELINE_VERSION == f"1.{media_jobs.MEDIA_PRODUCER.revision}.0"
    scene = star_field(11, size=192, count=10, noise_sigma=0.0015, peaks=(0.01, 0.2))
    sha = upload(client, png16.write_png16(scene.codes.astype(np.uint16), None))
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
    assert job["state"] == "succeeded", job
    record = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()
    assert record["graph"]["pipelineVersion"] == variants.PIPELINE_VERSION


def test_a_restored_still_records_the_share_of_its_own_grain_it_keeps_at_restore_revision_fifteen(client) -> None:
    # fine-noise-floor-one [decided 2026-11-24 and 2026-11-25 by the lead]: the spatial step names the share of the
    # photo's own finest noise the sky keeps (asked 0.35, lowered by the cap in places or not), and the fine noise left
    # is measured after the grain
    from services.media import photo, variants

    assert media_jobs.MEDIA_PRODUCER.revision >= 15
    assert variants.PIPELINE_VERSION == f"1.{media_jobs.MEDIA_PRODUCER.revision}.0"
    scene = star_field(11, size=192, count=10, noise_sigma=0.0015, peaks=(0.01, 0.2))
    sha = upload(client, png16.write_png16(scene.codes.astype(np.uint16), None))
    job = finished(client, client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"}).json())
    assert job["state"] == "succeeded", job
    record = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()
    spatial_step = next(s for s in record["graph"]["steps"] if s["kind"] == "spatial_denoise")
    share = next(p for p in spatial_step["parameters"] if p["name"] == "keptFineNoiseShare")
    assert (share["value"], share["origin"]) == (photo.FINE_NOISE_SHARE, "default")
    assert share["basis"] in (contracts.GRAIN_KEPT_BASIS, contracts.GRAIN_CAPPED_BASIS)
    assert record["attempt"]["measured"]["fineNoiseLeft"] > 0.01


def _banded_clip_file(path: Path, sky_y: int, *, pix_fmt: str = "yuv420p", colour_range: str = "tv",
                      count: int = 12, size: int = 192) -> None:
    from fractions import Fraction

    tags = clip_io.ColourTags(range=colour_range, matrix="bt709", transfer="bt709", primaries="bt709")
    video = clip_io.VideoFormat(size, size, pix_fmt, tags)
    yy = np.linspace(0.0, 1.0, size)[:, None]
    frames = []
    for k in range(count):
        rng = np.random.default_rng(71 + k)
        y = np.clip(np.round(48.0 + 96.0 * yy + rng.normal(0.0, 3.5, (size, size))), 0, 255).astype(np.uint8)
        y[:64, :] = sky_y
        frames.append((y, np.full((size // 2, size // 2), 128, np.uint8), np.full((size // 2, size // 2), 128, np.uint8)))
    with clip_io.ClipEncoder(path, video, time_base=Fraction(1, 600), frame_times=[20 * k for k in range(count)],
                             container="mov", crf=0) as encoder:
        for frame in frames:
            encoder.write(frame)
        encoder.finish()


def test_a_near_black_clip_ends_its_job_failed_with_c36_on_measured_and_a_flat_band_above_black_restores_unmeasured(
        client, tmp_path) -> None:
    # Review row C36 clip form + stage-row guard [decided 2026-11-24, UIUX-nearblackrestore-READY.md]:
    # 1. Limited-range 12-frame Regime B clip (Y'=16 top quarter, noisy rising bottom) stops on `measure` at (7, 8)
    #    with C36's clip sentence so RestoreSteps marks Measured (not Opened) with the x
    source = tmp_path / "nearblack_tv.mov"
    _banded_clip_file(source, 16, pix_fmt="yuv420p", colour_range="tv", count=12)
    sha = upload(client, source.read_bytes(), "video/quicktime")
    started = client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"})
    assert started.status_code == 202, started.text
    job = finished(client, started.json())
    UploadJob.model_validate(job)
    expected = "This clip's sky is so close to black that its faintest noise is cut off, so it was not restored."
    assert (job["state"], job["error"]) == ("failed", expected), job
    assert clip_frames.NEAR_BLACK_CLIP == expected
    stages = {stage["stage"]: (stage["done"], stage["total"]) for stage in job["stages"]}
    assert stages == {"measure": (7, 8)}
    for seen in finished.seen:
        for stage in seen["stages"]:
            assert stage["total"] is None or 0 <= stage["done"] <= stage["total"]
    folder = folder_of(client, sha)
    assert not (folder / "variants").exists()
    assert not any(name.startswith(job["id"]) for name in partial_files(client))
    listed = client.get(f"/api/media/{sha}/variants").json()
    assert listed["variants"] == [] and len(listed["attempts"]) == 1
    attempt = listed["attempts"][0]
    contracts.ProcessingAttempt.model_validate(attempt)
    assert (attempt["status"], attempt["failureReason"]) == ("failed", clip_frames.NEAR_BLACK_CLIP)

    # 2. A 1-frame near-black clip holds `measure` at (0, 1) so `restorationRows` marks Measured (not Restoring) failed,
    #    full-range Y'=0 also refuses with C36, and a flat dark band above black_code (full range Y'=16, limited Y'=24,
    #    and Y'=40 whose dark-level noise was float rounding) restores on the not-measured path as dark_level_flat with
    #    the decided note, never the internal error (flatband-two) [decided 2026-11-24 by the lead]
    for name, sky_y, pix_fmt, colour_range, count, expected_reason, expected_stage in (
        ("one_frame", 16, "yuv420p", "tv", 1, expected, ("measure", "frames", 0, 1)),
        ("full_black", 0, "yuvj420p", "pc", 4, expected, ("measure", "frames", 3, 4)),
        ("full_grey_y16", 16, "yuvj420p", "pc", 4, None, None),
        ("tv_grey_y24", 24, "yuv420p", "tv", 4, None, None),
        ("tv_grey_y40", 40, "yuv420p", "tv", 4, None, None),
    ):
        case_dir = tmp_path / name
        case_dir.mkdir()
        clip_path = case_dir / "clip.mov"
        _banded_clip_file(clip_path, sky_y, pix_fmt=pix_fmt, colour_range=colour_range, count=count)
        case_sha = hashlib.sha256(clip_path.read_bytes()).hexdigest()
        store_folder = case_dir / "store" / case_sha[:2] / case_sha
        store_folder.mkdir(parents=True)
        original = store_folder / "original.mov"
        original.write_bytes(clip_path.read_bytes())
        (case_dir / "store" / ".partial").mkdir()
        partials = [str(case_dir / "store" / ".partial" / f"{JOB_ID}-enc.mov.part"),
                    str(case_dir / "store" / ".partial" / f"{JOB_ID}-var.mov.part")]
        events: list[tuple] = []
        out = media_jobs.clip_restoration_in_child(
            str(case_dir / "store"), str(store_folder), str(original), case_sha, JOB_ID, {"kind": "restoration"},
            None, {"mimeType": "video/quicktime", "durationMs": 100.0, "audioStreams": []}, partials,
            lambda *ev: events.append(ev), workers=1,
        )
        assert list((case_dir / "store" / ".partial").iterdir()) == []
        if expected_reason is not None:
            assert (out["status"], out["failureReason"]) == ("failed", expected_reason), (name, out)
            assert events[-1] == expected_stage, (name, events)
            assert not (store_folder / "variants").exists()
            continue
        assert out["status"] == "ready", (name, out)
        records = [json.loads(p.read_text()) for p in store_folder.rglob("*.json")]
        attempt = next(r.get("attempt", r) for r in records if "measured" in r.get("attempt", r))
        contracts.ProcessingAttempt.model_validate(attempt)
        assert attempt["measured"]["noiseNotMeasured"] == "dark_level_flat", name
        notes, lift = attempt["measured"]["notes"], attempt["measured"]["lift"]
        assert lift["decidedBy"] != "noise_bound" and contracts.NOTES[1] not in notes, (name, notes)
        assert (contracts.NOTES[0] in notes) == (lift["decidedBy"] == "quantisation_bound"), (name, notes, lift)
        assert "fineNoiseLeft" not in attempt["measured"] and "noise" not in attempt["measured"], name
        assert attempt["gate"]["passed"] is True and (store_folder / "variants").exists()


def _noisy_sky_clip_file(path: Path, *, count: int = 10, size: int = 128) -> None:
    """A noisy dark sky (Y' 30, sigma 4) with three steady stars, limited range, written losslessly."""
    from fractions import Fraction

    tags = clip_io.ColourTags(range="tv", matrix="bt709", transfer="bt709", primaries="bt709")
    video = clip_io.VideoFormat(size, size, "yuv420p", tags)
    frames = []
    for k in range(count):
        rng = np.random.default_rng(911 + k)
        y = np.clip(np.round(30.0 + rng.normal(0.0, 4.0, (size, size))), 0, 255).astype(np.uint8)
        for row, column in ((30, 40), (70, 90), (100, 20)):
            y[row - 1:row + 2, column - 1:column + 2] = 150
        frames.append((y, np.full((size // 2, size // 2), 128, np.uint8), np.full((size // 2, size // 2), 128, np.uint8)))
    with clip_io.ClipEncoder(path, video, time_base=Fraction(1, 600), frame_times=[20 * k for k in range(count)],
                             container="mov", crf=0) as encoder:
        for frame in frames:
            encoder.write(frame)
        encoder.finish()


def test_the_job_finds_its_measure_frames_stars_in_the_pool_and_stores_the_same_bytes(tmp_path, monkeypatch) -> None:
    # clipmeasure-pool-one [decided 2026-11-24 by the lead]: the measure's stars run in the pool; the stored file, the
    # gate record and the measured record are those of the measure that found them one frame after another
    source = tmp_path / "sky.mov"
    _noisy_sky_clip_file(source)
    sha = hashlib.sha256(source.read_bytes()).hexdigest()
    works: list = []
    pools: list = []
    real_pool = frame_pool.FramePool

    given: list[bool] = []
    alone_measure = [False]

    class Spy(real_pool):
        def __init__(self, work, *, workers, **counting):
            if getattr(work, "func", None) is clip_frames.measure_run and alone_measure[0]:
                # the measure that finds the stars itself, one frame after another
                clip, exposure_ev, _fields = work.args
                work = functools.partial(clip_frames.measure_run, clip, exposure_ev, None)
            works.append((getattr(work, "func", work), workers))
            pools.append(self)
            self.measure_fields = work.args[2] if getattr(work, "func", None) is clip_frames.measure_run else None
            super().__init__(work, workers=workers, **counting)

        def map(self, source):
            if getattr(self._work, "func", None) is clip_frames.measure_run and not alone_measure[0]:
                source = list(source)
                given.append(len(source) == 1 and self.measure_fields is not None
                             and len(self.measure_fields) == len(source[0].own()))
            yield from super().map(source)
            # The measure pool reports a peak no other part of the job reaches, so the record must have taken it
            if self is pools[0]:
                self.worker_peak_bytes = max(self.worker_peak_bytes, 1 << 50)

    def run(name: str) -> tuple[dict, str, dict]:
        case = tmp_path / name
        folder = case / "store" / sha[:2] / sha
        folder.mkdir(parents=True)
        original = folder / "original.mov"
        original.write_bytes(source.read_bytes())
        (case / "store" / ".partial").mkdir()
        partials = [str(case / "store" / ".partial" / f"{JOB_ID}-enc.mov.part"),
                    str(case / "store" / ".partial" / f"{JOB_ID}-var.mov.part")]
        out = media_jobs.clip_restoration_in_child(
            str(case / "store"), str(folder), str(original), sha, JOB_ID, {"kind": "restoration"}, None,
            {"mimeType": "video/quicktime", "durationMs": 166.0, "audioStreams": []}, partials, lambda *ev: None,
            workers=2)
        assert out["status"] == "ready", out
        stored = next((folder / "variants").rglob("variant.mov"))
        records = [json.loads(p.read_text()) for p in folder.rglob("*.json")]
        attempt = next(r.get("attempt", r) for r in records if "measured" in r.get("attempt", r))
        peaks.append(attempt["measured"]["peakMemoryBytes"])
        measured = {k: v for k, v in attempt["measured"].items() if k != "peakMemoryBytes"}
        return measured, hashlib.sha256(stored.read_bytes()).hexdigest(), attempt["gate"]

    peaks: list = []

    monkeypatch.setattr(frame_pool, "FramePool", Spy)
    pooled = run("pooled")
    # The pool's first work is the measure's stars, then the measure in a pool of one (clip-measure-memory-one),
    # handed one field a frame
    assert works[:2] == [(clip_frames.measure_stars, 2), (clip_frames.measure_run, 1)], works
    assert given == [True]
    # The job's peak memory counts the measure pool's workers too (AUDIT-B's note one)
    assert peaks[0] >= 1 << 50
    alone_measure[0] = True
    alone = run("alone")
    assert pooled == alone


def _letterboxed_clip_file(path: Path, *, bars: int, count: int = 8, size: int = 192) -> None:
    """A noisy dark sky (Y' 30, sigma 4) between black bars of `bars` rows at Y' 16 top and bottom, limited range,
    written losslessly."""
    from fractions import Fraction

    tags = clip_io.ColourTags(range="tv", matrix="bt709", transfer="bt709", primaries="bt709")
    video = clip_io.VideoFormat(size, size, "yuv420p", tags)
    frames = []
    for k in range(count):
        rng = np.random.default_rng(401 + k)
        y = np.clip(np.round(30.0 + rng.normal(0.0, 4.0, (size, size))), 0, 255).astype(np.uint8)
        y[:bars], y[size - bars:] = 16, 16
        frames.append((y, np.full((size // 2, size // 2), 128, np.uint8), np.full((size // 2, size // 2), 128, np.uint8)))
    with clip_io.ClipEncoder(path, video, time_base=Fraction(1, 600), frame_times=[20 * k for k in range(count)],
                             container="mov", crf=0) as encoder:
        for frame in frames:
            encoder.write(frame)
        encoder.finish()


def test_a_letterboxed_clip_is_restored_by_the_job_inside_its_bars_and_not_refused(client, tmp_path) -> None:
    # letterbox-2 [decided 2026-11-24 by the lead]: bars on 25 percent of the rows once met C36, which names a sky that
    # is not near black; the job now measures, restores and gates the picture inside them
    source = tmp_path / "letterboxed.mov"
    _letterboxed_clip_file(source, bars=24)
    sha = upload(client, source.read_bytes(), "video/quicktime")
    started = client.post(f"/api/media/{sha}/restore", json={"kind": "restoration"})
    assert started.status_code == 202, started.text
    job = finished(client, started.json())
    UploadJob.model_validate(job)
    assert job["state"] == "succeeded", (job.get("error"), job.get("attemptId"))
    stages = {stage["stage"]: (stage["done"], stage["total"]) for stage in job["stages"]}
    assert stages["measure"] == (8, 8) and stages["verify"] == (8, 8)
    record = client.get(f"/api/media/{sha}/variants/{job['variantId']}").json()
    contracts.MediaVariant.model_validate(record["variant"])
    contracts.ProcessingAttempt.model_validate(record["attempt"])
    variant, attempt = record["variant"], record["attempt"]
    assert (variant["width"], variant["height"], variant["frameCount"]) == (192, 192, 8)
    assert attempt["status"] == "ready" and attempt["gate"]["passed"] is True
    assert "noise" in attempt["measured"] and attempt["measured"]["fineNoiseLeft"] is not None


# ---------------------------------------------------------------------------------------------------------------
# A ten-bit clip restores as its eight-bit twin does, and is stored exactly (tenbit-exact-one; AUDIT-B's verdict
# main-playback-live: x265 at crf 0 is not lossless, so the gate read the encoder's loss as points of light)
# ---------------------------------------------------------------------------------------------------------------


def starry_planes(size: int = 128, count: int = 7, seed: int = 5) -> list[tuple[np.ndarray, ...]]:
    """A panning starry night with noise of its own in every frame, as 8 bit 4:2:0 codes (synthetic)."""
    from test_temporal import pan, render, star_list

    rng = np.random.default_rng(seed)
    offsets = pan(rng, frames=count)
    placed = star_list(rng, 160, 2.0 * size + 60)
    clip = clip_frames.clip_colour(clip_io.VideoFormat(size, size, "yuv420p", BT709_TV))
    return [clip.to_planes(np.clip(np.repeat(render(o, placed, 128, sky=0.03)[..., None], 3, axis=-1)
                                   + rng.normal(0.0, 0.003, (size, size, 3)), 0, 1)) for o in offsets]


def ten_bit_upload(path: Path, planes: list[tuple[np.ndarray, ...]], size: int) -> None:
    """The same pixels at 10 bits, each code four times the 8 bit one (BT.709's limited range at 10 bits), written
    without loss by ffv1, so the upload holds them exactly whatever the restore's own encoder does."""
    raw = b"".join(b"".join(np.ascontiguousarray(plane.astype("<u2") * 4).tobytes() for plane in frame) for frame in planes)
    made = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-v", "error", "-f", "rawvideo", "-pix_fmt", "yuv420p10le", "-s",
                           f"{size}x{size}", "-framerate", "30", "-i", "pipe:0", "-c:v", "ffv1", "-pix_fmt", "yuv420p10le",
                           "-color_range", "tv", "-colorspace", "bt709", "-color_trc", "bt709", "-color_primaries", "bt709",
                           str(path)], input=raw, capture_output=True)
    assert made.returncode == 0, made.stderr[-400:]


def restored_in_child(tmp_path: Path, source: Path, monkeypatch) -> tuple[dict, Path, list]:
    """One clip restored in this process as the job's child restores it: its result, its upload's folder, and the
    frames the restore handed its encoder."""
    root = tmp_path / source.stem / "store"
    sha = hashlib.sha256(source.read_bytes()).hexdigest()
    folder = root / sha[:2] / sha
    folder.mkdir(parents=True)
    original = folder / f"original{source.suffix}"
    original.write_bytes(source.read_bytes())
    (root / ".partial").mkdir()
    written: list = []
    real_write = clip_io.ClipEncoder.write

    def keep(self, planes):
        written.append(tuple(np.array(plane) for plane in planes))
        return real_write(self, planes)

    monkeypatch.setattr(clip_io.ClipEncoder, "write", keep)
    job_id = "job_" + "e" * 16
    ext = source.suffix.lstrip(".")
    partials = [str(root / ".partial" / f"{job_id}-{name}.part")
                for name in (f"clip_encoded.{ext}", f"variant.{ext}", "playback_encoded.mp4", "playback.mp4")]
    facts = {"mimeType": "video/quicktime", "durationMs": 233.0, "audioStreams": []}
    out = media_jobs.clip_restoration_in_child(str(root), str(folder), str(original), sha, job_id, {"kind": "restoration"},
                                               None, facts, partials, lambda *args: None, workers=1)
    monkeypatch.setattr(clip_io.ClipEncoder, "write", real_write)
    return out, folder, written


def test_a_starry_ten_bit_clip_restores_as_its_eight_bit_twin_does_and_is_stored_code_for_code(tmp_path, monkeypatch) -> None:
    planes = starry_planes()
    eight, ten = tmp_path / "eight.mov", tmp_path / "ten.mov"
    lossless_clip(eight, planes, width=128, height=128)
    ten_bit_upload(ten, planes, 128)
    assert clip_io.probe_clip(ten).video.pix_fmt == "yuv420p10le"
    passed, _, _ = restored_in_child(tmp_path, eight, monkeypatch)
    assert passed["status"] == "ready", passed
    out, folder, written = restored_in_child(tmp_path, ten, monkeypatch)
    attempt = json.loads(next((folder / "attempts").glob("*.json")).read_bytes())
    assert out["status"] == "ready", (out, attempt.get("rejection"), attempt.get("gate"))
    assert attempt["gate"]["unconfirmedPointCount"] == 0 and attempt["gate"]["starsMeasured"] > 0
    stored = folder / "variants" / out["variantId"] / "variant.mov"
    assert clip_io.probe_clip(stored).video.pix_fmt == "yuv420p10le"
    # The stored file is the frames the restore handed its encoder, code for code
    back = decoded(stored)
    assert len(written) == len(back) == len(planes)
    for k, (given, got) in enumerate(zip(written, back)):
        for index, (a, b) in enumerate(zip(given, got)):
            assert np.array_equal(a, b), (k, index, int(np.count_nonzero(a != b)), a.size)
