"""band-rule-one [decided 2026-11-29 06:36 by the lead]: a still's gate and passes read the band beside every kept
region (a star's footprint, a bloom, a bright region) by its own rule, against the original's own free sky there, since
the store sets a kept core to the original and blends a kept edge from the stored sky round it, so a star the restore
made there reaches the stored file cut, and the detector's shape tests may not see it. Every place main refuses is
still refused, and AUDIT-B's star in the notch of rp-b-16's crown is refused too.
"""
from __future__ import annotations

import dataclasses
import math

import numpy as np
import pytest
from scipy import ndimage

from photo_frames import REPO_ROOT
from services.media import gate, photo, stars

from test_photo import painted

# Reading the PNGs back starts ffmpeg: each test has its own bound (child_bounds.py)
from child_bounds import bounded  # noqa: E402,F401

SIZE = 96
SKY = 20.0  # the sky's luma in codes of 255
GRAIN = 0.5  # its grain, in the same codes
CENTRE = 48.0
KEPT_RADIUS = 6.0


def band_scene(seed: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The original's luma (a sky with grain), a kept disc at the centre and no clipped region."""
    rng = np.random.default_rng(seed)
    original = SKY + GRAIN * rng.standard_normal((SIZE, SIZE))
    kept = disc(CENTRE, CENTRE, KEPT_RADIUS)
    return original, kept, np.zeros((SIZE, SIZE), dtype=bool)


def star_at(x: float, y: float, peak: float) -> np.ndarray:
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float64)
    return peak * np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * gate.STAR_SIGMA_PX**2))


def disc(x: float, y: float, radius: float) -> np.ndarray:
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float64)
    return np.hypot(xx - x, yy - y) <= radius


def smoothed(original: np.ndarray, kept: np.ndarray) -> np.ndarray:
    """The restore's sky: the free samples smoothed without the kept ones, each kept sample stored as the original."""
    return np.where(kept, original, gate.free_sky(original, kept))


def test_the_band_is_the_free_samples_within_its_reach_of_a_kept_sample() -> None:
    _, kept, _ = band_scene(1)
    band = gate.beside_band(kept)
    distance = ndimage.distance_transform_edt(~kept)
    assert np.array_equal(band, ~kept & (distance <= gate.KEPT_BAND_PX))
    assert not gate.beside_band(np.zeros((8, 8), dtype=bool)).any()


@pytest.mark.parametrize("gap", [1.0, 2.0, 3.0])
@pytest.mark.parametrize("seed", [2, 3, 4])
def test_a_star_the_restore_made_beside_a_kept_region_and_cut_by_it_is_raised(seed: int, gap: float) -> None:
    original, kept, clipped = band_scene(seed)
    x = CENTRE + KEPT_RADIUS + gap
    stored = smoothed(original, kept)
    assert not gate.beside_raised(stored, original, kept, clipped), "the control: the smoothed sky raises nothing"
    made = np.where(kept, original, stored + star_at(x, CENTRE, gate.SENSITIVITY_PEAK_CODES))
    places = gate.beside_raised(made, original, kept, clipped)
    assert any(math.hypot(p.x_px - x, p.y_px - CENTRE) <= stars.MATCH_RADIUS_PX for p in places), places


def test_a_star_the_original_recorded_beside_a_kept_region_is_not_made_light() -> None:
    original, kept, clipped = band_scene(5)
    x = CENTRE + KEPT_RADIUS + 2.0
    original = original + star_at(x, CENTRE, 3 * gate.SENSITIVITY_PEAK_CODES)
    stored = smoothed(original, kept)
    near = disc(x, CENTRE, 3.0)
    stored = np.where(near, original, stored)  # the passes took the original back over it
    assert not gate.beside_raised(stored, original, kept, clipped)


def test_the_band_rule_reads_only_the_band_and_never_a_clipped_sample() -> None:
    original, kept, clipped = band_scene(6)
    stored = smoothed(original, kept)
    far = np.where(kept, original, stored + star_at(CENTRE + KEPT_RADIUS + 12.0, CENTRE, gate.SENSITIVITY_PEAK_CODES))
    assert not gate.beside_raised(far, original, kept, clipped), "a star past the band is the detector's"
    x = CENTRE + KEPT_RADIUS + 2.0
    made = np.where(kept, original, stored + star_at(x, CENTRE, gate.SENSITIVITY_PEAK_CODES))
    clipped_round = disc(x, CENTRE, 4.0)
    assert not gate.beside_raised(made, original, kept, clipped_round)


def test_a_pass_takes_the_original_back_over_a_point_the_band_rule_finds(monkeypatch) -> None:
    # A star the restore made 4 px from a kept core, past NEAR_CORE_PX, in the band: the pass sets its disc to the
    # original itself, since the sky there is smoothed from one side; the settling after the passes is turned off, so
    # the pass alone is read (the mutant that smooths such a point instead survived every other test)
    monkeypatch.setattr(gate, "BESIDE_SETTLE_ROUNDS", 0)
    size = 256
    rng = np.random.default_rng(35)
    linear = np.full((size, size, 3), 0.1) + 0.00002 * rng.standard_normal((size, size, 3))
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float64)
    weight = (np.hypot(xx - 128.0, yy - 128.0) <= 8.0).astype(np.float64)
    x = 128.0 + 8.0 + 4.0
    star = (gate.SENSITIVITY_PEAK_CODES / 255) * np.exp(-((xx - x) ** 2 + (yy - 128.0) ** 2) / (2 * gate.STAR_SIGMA_PX**2))
    field = stars.StarField((), weight, np.zeros((size, size), bool), 0, 0, 0)
    result = gate.dissolve(linear + star[..., None], linear=linear, to_stored=lambda light: np.clip(light, 0, 1) * 65535,
                           to_original_codes=lambda light: np.clip(light, 0, 1) * 255,
                           original=gate.Original(np.zeros((0, 2))), kept=gate.Kept(field, weight, beside=True))
    assert result.per_pass and result.per_pass[0] >= 1
    window = (slice(127, 130), slice(int(x) - 1, int(x) + 2))
    assert np.array_equal(result.working[window], linear[window])


def test_a_still_reads_the_band_and_a_clip_frame_does_not() -> None:
    field = stars.StarField((), np.zeros((8, 8)), np.zeros((8, 8), bool), 0, 0, 0)
    codes = np.zeros((8, 8, 3), dtype=np.uint16)
    assert gate.kept_regions(field, codes, 65535.0, np.zeros((8, 8)), None, beside=True).beside
    assert not gate.kept_regions(field, codes, 65535.0, np.zeros((8, 8)), None).beside


@pytest.mark.parametrize("over, raised", [(0.01, True), (-0.01, False)])
def test_a_sample_a_hair_over_the_bar_beyond_its_ring_is_raised_and_one_a_hair_under_is_not(
        over: float, raised: bool) -> None:
    # AUDIT-B's margin (its band-rule-one verdict): on a flat ring the sample's rise over its ring's surface is its own
    # rise over the sky, so the bar is read at its edge; the original lies 1 code under the ring, so the sample stands
    # more than RAISE_CODES over the original's free sky either way and the ring's bar alone decides
    sky = 20.0
    y, x = 48, 40
    stored = np.full((SIZE, SIZE), sky)
    stored[y, x] += gate.RAISE_CODES + over
    original = np.full((SIZE, SIZE), sky - 1.0)
    kept = np.zeros((SIZE, SIZE), dtype=bool)
    kept[y, x + 4] = True
    places = gate.beside_raised(stored, original, kept, np.zeros((SIZE, SIZE), dtype=bool))
    assert [(p.x_px, p.y_px) for p in places] == ([(float(x), float(y))] if raised else [])


# AUDIT-B's places on real public photos, each a 768 px crop of the photo centred on the place (inside the frame),
# restored, a star of the stated sensitivity painted there and the kept regions stored as the job stores them
# (`gate.kept_samples`). On main 4cae0a362's code the star in the notch of rp-b-16's crown, 1 px from a kept sample,
# passed the whole gate [tested: .lanetools/kd2/crop_main.log, main f0b4a8047, the same gate]; the places main refused
# stay refused; rp-c-10 (1181, 4200)'s crop main does not restore at all
NOTCH = ("rp-b-16", 2686, 73)
MAIN_REFUSES = (("rp-d-02", 5483, 2741), ("rp-d-02", 5075, 3390), ("rp-c-10", 7226, 5020))
MAIN_LEAVES_UNRESTORED = ("rp-c-10", 1181, 4200)
# Unsolved on real data [tested, keep-dark-one v2, .lead/kiro/reports/RESTORE-PHOTO/keep-dark-two-question-2.md]: the
# restore's own light beside the kept region there is not separable by the rings round it from a star of 4 codes
UNSOLVED = ("rp-a-01", 2098, 52)
CROP_PX = 768


def crop_restored(photo_id: str, x: int, y: int) -> tuple[photo.StillRestoration, int, int]:
    from services.media import decode

    still = decode.decode_still(REPO_ROOT / f".cache/real-photos/{photo_id}/{photo_id}.jpg")
    height, width = np.shape(still.samples)[:2]
    top, left = int(np.clip(y - CROP_PX // 2, 0, height - CROP_PX)), int(np.clip(x - CROP_PX // 2, 0, width - CROP_PX))
    crop = dataclasses.replace(still, samples=np.ascontiguousarray(
        np.asarray(still.samples)[top:top + CROP_PX, left:left + CROP_PX]))
    return photo.restore_still(crop), x - left, y - top


def stored_as_the_job_stores(result: photo.StillRestoration, x: float, y: float, peak16: float) -> np.ndarray:
    return gate.kept_samples(painted(result.picture, x, y, peak16), result.context.expected,
                             result.context.kept.weight).astype(np.uint16)


def refused_at(result: photo.StillRestoration, stored: np.ndarray, x: float, y: float) -> bool:
    verdict = photo.check(result, stored)
    return not verdict.gate["passed"] and any(
        math.hypot(p.x_px - x, p.y_px - y) <= stars.MATCH_RADIUS_PX + 2 for p in verdict.unconfirmed)


def painted_trial(photo_id: str, x: int, y: int) -> tuple[photo.StillRestoration, bool]:
    result, cx, cy = crop_restored(photo_id, x, y)
    if result.status != "ready":
        return result, True
    peak16 = gate.SENSITIVITY_PEAK_CODES * gate.CODES_PER_8_BIT
    stored = stored_as_the_job_stores(result, cx, cy, peak16)
    window = (slice(cy - 6, cy + 7), slice(cx - 6, cx + 7))
    left = gate.stored_luma(stored[window].astype(np.float64)) - gate.stored_luma(
        np.asarray(result.picture)[window].astype(np.float64))
    assert float(left.max()) >= gate.SENSITIVITY_PEAK_CODES - 0.5, "the stored file holds the star at its peak"
    return result, refused_at(result, stored, cx, cy)


def photos(*places: tuple[str, int, int]) -> list[str]:
    return [f".cache/real-photos/{p}/{p}.jpg" for p, _, _ in places]


@pytest.mark.local_dataset(*photos(NOTCH))
def test_the_star_in_the_notch_of_a_real_crown_beside_a_kept_region_is_refused() -> None:
    result, refused = painted_trial(*NOTCH)
    assert result.status == "ready", result.gate
    assert refused


@pytest.mark.local_dataset(*photos(*MAIN_REFUSES))
@pytest.mark.parametrize(("photo_id", "x", "y"), MAIN_REFUSES)
def test_a_star_main_refuses_on_a_real_photo_is_still_refused(photo_id: str, x: int, y: int) -> None:
    result, refused = painted_trial(photo_id, x, y)
    assert result.status == "ready", result.gate
    assert refused


@pytest.mark.local_dataset(*photos(MAIN_LEAVES_UNRESTORED))
def test_a_crop_main_does_not_restore_stays_unrestored_or_refuses_the_star() -> None:
    _, refused = painted_trial(*MAIN_LEAVES_UNRESTORED)
    assert refused


@pytest.mark.local_dataset(*photos(UNSOLVED))
@pytest.mark.xfail(strict=True, reason="unsolved on real data: the restore's own light there hides a star of 4 codes")
def test_the_star_beside_rp_a_01s_kept_region_is_refused() -> None:
    result, refused = painted_trial(*UNSOLVED)
    assert result.status == "ready", result.gate
    assert refused
