"""detect-once-2: a still is detected once, and the phone solver searches the server's own list, so the marks on the
waiting photo and the result's observed points are one list (DECIDED-BY-LEAD, 27 Nov 21:54).

Before it a still was detected twice: by the server on its luma in codes (the list the wait shows, `_publish_measured`)
and by the phone solver on the same luma over 255 (the list its solution's observed findings come from). On the sixty
public photos the two counts differed on ten [tested, detect-once-measure-1], for two causes in the detector, both
measured on those photos (`.lanetools/detectonce/floorprobe.py` and `.lanetools/sixcause/`):
- its absolute noise floor (`ABSOLUTE_NOISE_FLOOR`, 0.001 in whatever units the luma is in) binds on the luma over 255
  wherever the sky's measured noise is under 0.255 codes, and never on the codes: rp-b-22 947 against 857 detections,
  947 on both with the floor at 0;
- exact ties: residual values equal in codes are split by one rounding step over 255, at the peak test (rp-b-08,
  rp-c-05: a tied pair both kept in codes) and in the stars the frame's profile is built from (rp-b-03, rp-a-03,
  rp-c-13, rp-d-02: a star whose two core pixels tie fails its own isolation test in codes), which moves the gate
  shares by about 5e-5 and with them the faint detections at the gate.
These tests hold the first cause on a built frame, that flux is the only field of a detection in the luma's units, that
a still's whole solve detects once and hands every phone pass the server's list with its flux over 255, that the served
observed points are the published marks, and that a clip keeps its own phone detection (its server detection is floored
by the frames' rounding, FIELD field-8, which the phone solver's is not).
"""

from __future__ import annotations

import dataclasses
import hashlib
import io
import json
import shutil
import subprocess
import time
from typing import Any

import numpy as np
from PIL import Image
import pytest
from scipy import ndimage
from fastapi.testclient import TestClient

from services.api import app
from services.ingest import jobs as ingest_jobs, router as ingest_router
from services.ingest import runner as job_runner
from services.ingest.store import IngestStore
from services.science import detector
from services.science import phone_photo_solver as pps

ASSET = "src_0123456789abcdef"


def _stars(h: int, w: int, amplitudes: list[float], seed: int) -> np.ndarray:
    """Gaussian stars (sigma 1.3 px) of the given amplitudes, each in its own 24 px cell so none blend."""
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w))
    cells = [(cy, cx) for cy in range(12, h - 12, 24) for cx in range(12, w - 12, 24)]
    yy, xx = np.mgrid[0:h, 0:w]
    for (cy, cx), amp in zip(cells, amplitudes):
        y, x = cy + rng.uniform(-3, 3), cx + rng.uniform(-3, 3)
        out += amp * np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2.0 * 1.3**2))
    return out


def _continuous_luma(noise_codes: float, seed: int = 5, h: int = 240, w: int = 336) -> np.ndarray:
    """A luma in codes on no grid (white noise of `noise_codes` round 20) with faint and bright stars."""
    rng = np.random.default_rng(seed)
    amplitudes = list(np.linspace(0.1, 3.0, 90) * noise_codes / 0.15)
    return 20.0 + rng.normal(0.0, noise_codes, (h, w)) + _stars(h, w, amplitudes, seed)


def _positions(detections: list) -> list[tuple[float, float]]:
    return sorted((d.x_px, d.y_px) for d in detections)


def test_the_noise_floor_binds_on_the_luma_over_255_and_not_on_its_codes(monkeypatch: pytest.MonkeyPatch) -> None:
    # A sky whose noise is 0.15 codes: under the floor's 0.255 codes over 255, far over its 0.001 codes in codes
    luma = _continuous_luma(0.15)
    codes = detector.detect_point_sources(luma, asset_id=ASSET)
    over_255 = detector.detect_point_sources(luma / 255.0, asset_id=ASSET)
    assert len(over_255) < len(codes), (len(codes), len(over_255))
    # With no floor the two scales find the same points: the floor is what parts them here
    monkeypatch.setattr(detector, "ABSOLUTE_NOISE_FLOOR", 0.0)
    codes0 = detector.detect_point_sources(luma, asset_id=ASSET)
    over0 = detector.detect_point_sources(luma / 255.0, asset_id=ASSET)
    assert len(codes0) == len(codes)
    assert len(over0) == len(codes0)
    assert np.allclose(_positions(over0), _positions(codes0), rtol=0.0, atol=1e-6)


def _same(a: Any, b: Any, rel: float = 1e-9) -> bool:
    if isinstance(a, float) and isinstance(b, float):
        return a == b or abs(a - b) <= rel * max(abs(a), abs(b))
    return a == b


# The frame's measures built on its fitted star profile (least squares to its default tolerance of 1e-8) agree across
# the two scales to that tolerance, not to the rounding: 2.9e-8 apart on the frame below [tested]
FIT_REL = 1e-6


# What of a detection is in the luma's own units, each with the power of the scale it goes with: the flux (a sum of
# the residual) over the scale, and the frame's two expected SNRs (a model star of peak 1 in those units over the
# filters' noise) times it. Every other field is in pixels, a ratio, a count or a flag.
SCALE_BOUND = {"flux": -1, "expected_snr_matched": 1, "expected_snr_whitened": 1}


def test_a_detections_fields_in_the_lumas_units_are_its_flux_and_the_frames_expected_snrs() -> None:
    # Noise of 2 codes: the floor binds on neither scale, and the luma sits on no grid, so nothing ties
    luma = _continuous_luma(2.0)
    codes = detector.detect_point_sources(luma, asset_id=ASSET)
    over_255 = detector.detect_point_sources(luma / 255.0, asset_id=ASSET)
    assert len(codes) == len(over_255) > 20
    for a, b in zip(sorted(codes, key=lambda d: (d.x_px, d.y_px)), sorted(over_255, key=lambda d: (d.x_px, d.y_px))):
        assert a.frame is not None and b.frame is not None
        for record_a, record_b, rel in ((a, b, 1e-9), (a.frame, b.frame, FIT_REL)):
            for f in dataclasses.fields(record_a):
                if f.name == "frame":
                    continue
                va, vb = getattr(record_a, f.name), getattr(record_b, f.name)
                if f.name in SCALE_BOUND and va is not None:
                    va = va * 255.0 ** SCALE_BOUND[f.name]
                assert _same(va, vb, rel), (f.name, va, vb)


def _jpeg(h: int = 240, w: int = 320, stars: int = 14, seed: int = 7) -> bytes:
    """An 8-bit night photo of random stars on correlated noise, tagged with a phone camera so the phone solver runs."""
    rng = np.random.default_rng(seed)
    sky = 18.0 + ndimage.gaussian_filter(rng.normal(0.0, 4.0, (h, w)), 1.0)
    for _ in range(stars):
        cx, cy, amp = rng.uniform(8, w - 8), rng.uniform(8, h - 8), rng.uniform(30.0, 140.0)
        y0, y1, x0, x1 = int(cy) - 6, int(cy) + 7, int(cx) - 6, int(cx) + 7
        yy, xx = np.mgrid[y0:y1, x0:x1]
        sky[y0:y1, x0:x1] += amp * np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (2.0 * 1.3**2))
    luma = np.clip(np.round(sky), 0.0, 255.0).astype(np.uint8)
    return _tagged(Image.fromarray(np.stack([luma, luma, luma], axis=-1), "RGB"), "JPEG", quality=95)


def _tagged(image: Image.Image, fmt: str, **kwargs: Any) -> bytes:
    exif = image.getexif()
    exif[0x010F], exif[0x0110] = "Synthetic", "Test Phone"
    out = io.BytesIO()
    image.save(out, fmt, exif=exif, **kwargs)
    return out.getvalue()


def _even_colour_png(h: int = 240, w: int = 336, seed: int = 11) -> bytes:
    """A colour photo whose sky's luma noise is about a tenth of a code: green flat, red and blue rounded from a
    spread of 0.6 codes, so the luma steps by 0.0722 and 0.2126 codes; stars faint to bright in every channel; tagged
    with a phone camera. Lossless, so the luma the solve reads is this one."""
    rng = np.random.default_rng(seed)
    stars = _stars(h, w, list(np.linspace(0.15, 6.0, 90)), seed)
    g = np.round(30.0 + stars)
    r = np.round(30.0 + rng.normal(0.0, 0.6, (h, w)) + stars)
    b = np.round(30.0 + rng.normal(0.0, 0.6, (h, w)) + stars)
    rgb = np.clip(np.stack([r, g, b], axis=-1), 0, 255).astype(np.uint8)
    return _tagged(Image.fromarray(rgb, "RGB"), "PNG")


def _solve(tmp_path: Any, body: bytes, content_type: str) -> tuple[dict, dict, list]:
    """A real solve through the routes; the job, its served solution and the measured lists the runner published."""
    caught: list[list[dict[str, Any]]] = []
    real_measured = job_runner.Runner._measured

    def catch(self: Any, job: Any, detections: Any) -> None:
        caught.append(json.loads(json.dumps(list(detections))))
        real_measured(self, job, detections)

    store = IngestStore(tmp_path / "store", max_bytes=400_000_000)
    app.dependency_overrides[ingest_router.get_ingest_store] = lambda: store
    patch = pytest.MonkeyPatch()
    patch.setattr(job_runner.Runner, "_measured", catch)
    try:
        with TestClient(app, base_url="http://127.0.0.1:8188") as client:
            sha = hashlib.sha256(body).hexdigest()
            assert client.post("/api/ingest", content=body, headers={"content-type": content_type}).status_code in (200, 201)
            job = client.post(f"/api/ingest/{sha}/solve").json()
            while job.get("state") in ("queued", "running"):
                time.sleep(0.05)
                job = client.get(f"/api/ingest/jobs/{job['id']}").json()
            solution = client.get(f"/api/ingest/{sha}/solution")
            return job, solution.json() if solution.status_code == 200 else {}, caught
    finally:
        patch.undo()
        app.dependency_overrides.pop(ingest_router.get_ingest_store, None)


@pytest.fixture
def in_process(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    monkeypatch.setattr(ingest_jobs, "_SOLVE_IN_PROCESS", True)
    return monkeypatch


def test_a_still_is_detected_once_and_every_phone_pass_searches_the_servers_list(
    in_process: pytest.MonkeyPatch, tmp_path: Any
) -> None:
    detections_made: list[list] = []
    handed: list[list] = []
    real_detect, real_solve = ingest_jobs.detect_point_sources, ingest_jobs.solve_phone_photo

    def detect(*args: Any, **kwargs: Any) -> Any:
        found = real_detect(*args, **kwargs)
        detections_made.append(found)
        return found

    def solve(*args: Any, **kwargs: Any) -> Any:
        handed.append(kwargs.get("detections"))
        return real_solve(*args, **kwargs)

    in_process.setattr(ingest_jobs, "detect_point_sources", detect)
    in_process.setattr(pps, "detect_point_sources", detect)
    in_process.setattr(ingest_jobs, "solve_phone_photo", solve)
    job, solution, _ = _solve(tmp_path, _jpeg(), "image/jpeg")
    assert job["state"] == "succeeded", job.get("error")
    assert len(detections_made) == 1, "a still is detected once, by the server"
    server = detections_made[0]
    assert handed, "the phone solver ran"
    assert all(given == [_over_255(d) for d in server] for given in handed)


def _over_255(d: Any) -> Any:
    """A server detection as the phone solver's own detection of the luma over 255 states it (SCALE_BOUND)."""
    frame = d.frame
    if frame is not None:
        frame = dataclasses.replace(
            frame, expected_snr_matched=None if frame.expected_snr_matched is None else frame.expected_snr_matched * 255.0,
            expected_snr_whitened=None if frame.expected_snr_whitened is None else frame.expected_snr_whitened * 255.0,
        )
    return dataclasses.replace(d, flux=d.flux / 255.0, frame=frame)


@pytest.mark.parametrize("units", ["codes", "0..1"])
def test_the_handed_list_is_on_the_scale_the_phone_solver_would_detect_on(units: str) -> None:
    # A float frame (a HEIF's tile grid, a grey still binned): in codes the phone solver reads its luma over 255, and
    # a luma already in 0..1 as it stands, so the server's list is handed over 255 or as it is
    luma = _continuous_luma(2.0)
    image = luma if units == "codes" else luma / 255.0
    server = detector.detect_point_sources(image, asset_id=ASSET)
    handed = ingest_jobs._PhoneDetections(image, ASSET, server)()
    assert handed == ([_over_255(d) for d in server] if units == "codes" else server)


def test_a_still_searches_the_servers_list_even_with_a_phone_detection_held_for_its_upload(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Only a clip's job prepares the phone solver's own detection; one held under a still's sha256 is never its list
    image = np.clip(np.round(_continuous_luma(2.0)), 0, 255).astype(np.uint8)
    server = detector.detect_point_sources(image.astype(np.float64), asset_id=ASSET)
    sha = "cd" * 32
    monkeypatch.setitem(ingest_jobs._PREPARED_PHONE, sha, server[:3])
    handed: list[list] = []

    def solve(*args: Any, **kwargs: Any) -> Any:
        handed.append(kwargs.get("detections"))
        raise RuntimeError("stop after the first pass")

    monkeypatch.setattr(ingest_jobs, "solve_phone_photo", solve)
    h, w = image.shape
    with pytest.raises(RuntimeError, match="stop after the first pass"):
        ingest_jobs._solve_chain(
            image, server, w, h, on_event=lambda *a: None, one_list=True, camera_meta=True, camera_label="Synthetic",
            fov_hint=60.0, obs_utc_iso=None, lat_deg=None, lon_deg=None, source_asset_id=ASSET, sha256=sha,
            solution_id="sol_0123456789abcdef",
        )
    assert handed == [[_over_255(d) for d in server]]


def test_a_clips_phone_passes_search_its_own_detection(in_process: pytest.MonkeyPatch, tmp_path: Any) -> None:
    made: dict[str, list] = {"server": [], "phone": []}
    handed: list[list] = []
    real_detect, real_solve = ingest_jobs.detect_point_sources, ingest_jobs.solve_phone_photo

    def detect(luma: Any, *args: Any, **kwargs: Any) -> Any:
        found = real_detect(luma, *args, **kwargs)
        made["phone" if float(np.max(luma)) <= 1.5 else "server"].append(found)
        return found

    def solve(*args: Any, **kwargs: Any) -> Any:
        handed.append(kwargs.get("detections"))
        return real_solve(*args, **kwargs)

    in_process.setattr(ingest_jobs, "detect_point_sources", detect)
    in_process.setattr(pps, "detect_point_sources", detect)
    in_process.setattr(ingest_jobs, "solve_phone_photo", solve)
    job, _, _ = _solve(tmp_path, _mp4(tmp_path), "video/mp4")
    assert job["state"] == "succeeded", job.get("error")
    assert len(made["server"]) == 1 and len(made["phone"]) == 1
    assert handed and all(given is made["phone"][0] for given in handed)


def _points(items: list[dict[str, Any]]) -> list[tuple[float, float]]:
    return sorted((float(d["xPx"]), float(d["yPx"])) for d in items)


def test_the_served_observed_points_are_the_marks_the_wait_showed(in_process: pytest.MonkeyPatch, tmp_path: Any) -> None:
    # A colour photo whose sky is so even that the floor binds over 255: two detections found different points here
    job, solution, caught = _solve(tmp_path, _even_colour_png(), "image/png")
    assert job["state"] == "succeeded", job.get("error")
    assert len(caught) == 1 and caught[0]
    findings = [f["sourceDetection"] for f in solution["findings"] if f.get("sourceDetection")]
    assert all(f["evidenceClass"] == "observed" for f in solution["findings"] if f.get("sourceDetection"))
    assert _points(findings) == _points(caught[0])


def _mp4(tmp_path: Any) -> bytes:
    h, w = 120, 160
    yy, xx = np.mgrid[0:h, 0:w]
    luma = np.full((h, w), 6.0)
    for idx in range(9):
        cx, cy = 14.0 + (idx * 37) % (w - 28), 12.0 + (idx * 23) % (h - 24)
        luma += 200.0 * np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (2.0 * 1.4**2))
    raw = np.clip(luma, 0, 255).astype(np.uint8).tobytes() * 3
    clip = tmp_path / "three.mp4"
    subprocess.run(
        [shutil.which("ffmpeg") or "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{w}x{h}",
         "-r", "3", "-i", "-", "-frames:v", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(clip)],
        input=raw, check=True, capture_output=True, timeout=60,
    )
    return clip.read_bytes()


@pytest.mark.parametrize("kind", ["still", "clip"])
def test_only_a_clip_makes_its_own_phone_detection(in_process: pytest.MonkeyPatch, tmp_path: Any, kind: str) -> None:
    made: list[int] = []
    real = ingest_jobs._PhoneDetectionsAlongside

    class Counting(real):  # type: ignore[misc, valid-type]
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            made.append(1)
            super().__init__(*args, **kwargs)

    in_process.setattr(ingest_jobs, "_PhoneDetectionsAlongside", Counting)
    body, content_type = (_jpeg(), "image/jpeg") if kind == "still" else (_mp4(tmp_path), "video/mp4")
    job, _, _ = _solve(tmp_path, body, content_type)
    assert job["state"] == "succeeded", job.get("error")
    assert len(made) == (0 if kind == "still" else 1)
