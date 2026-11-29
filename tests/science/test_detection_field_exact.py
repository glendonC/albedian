"""field-exact-one: the detection field measures each value it needs once, and is the same field to the bit as before.

`detection_field` measured the luma's value step three times, its clipped flats twice, its noise limits twice and the
strided luma's 7 x 7 medians twice, and `_clipped_spread` took a fresh median of every pass. Each later step now
reads the very value the first one computed, and the clipped spread reads each pass's median from one sorted copy:
on the public clip's frames as the restore job calls it, 715 fields and their 27238 detections the same to the bit,
about a seventh of the field's time [tested, field-measure-one, `.lanetools/fieldmeasure/` in the SCIENCE-INGEST
worktree].

The proof is kept here: the field as it stood before (main f0b4a8047), its eight changed functions copied verbatim
below, is run beside the detector's own on built frames [simulated: Gaussian stars on noise, seeded] of every kind the
detector branches on, and every array, every number and every list compared to the bit between the two runs (no pinned
hash of float output: both sides are computed here, on this machine)."""

from __future__ import annotations

import dataclasses
import math
import struct
import warnings

from hypothesis import given, settings, strategies as st
import numpy as np
import pytest
from scipy import ndimage

from services.science import detector
from services.science.detector import (
    ABSOLUTE_NOISE_FLOOR,
    BOX_GATE_SHARE,
    CLIPPED_GAUSSIAN_SPREAD,
    CLIP_MIN_STEPS,
    CLIP_PASSES_MAX,
    CLIP_SIGMAS,
    DetectionField,
    DetectionStatistic,
    EDGE_MARGIN_PX,
    FALSE_TARGET_PER_MP,
    GRID_NOISE_STEPS,
    GRID_PLAIN_FACTOR,
    LUMA_WEIGHTS,
    PEAK_GATE_SHARE,
    PROFILE_MIN_SIGMA_PX,
    STAR_OFFSETS_PX,
    _build_gaussian_psf_kernel,
    _clipped_flats,
    _elliptical_gaussian,
    _filter_shares,
    _frame_measures,
    _grouped_median_filter,
    _matched_noise_map,
    _model_star_footprint,
    _negative_count,
    _noise_limits,
    _noise_patches,
    _plain_noise,
    _profile_stars,
    _shrunk_covariance,
    _star_cores,
    _star_profile,
    _star_rating,
    _to_luma_2d,
    _use_whitened,
    _value_step,
    _whitened_filter,
)

# ---- The field before field-exact-one: services/science/detector.py on main f0b4a8047, these eight functions copied
# ---- verbatim (every other name they read is the detector's own, which the unit leaves as it was)


def _quantization_sigma(image: np.ndarray) -> float:
    """The rounding noise of the luma the detector sees: its value step / sqrt(12), 0 when it sits on no grid.

    For RGB the step is measured on the channels; a grey RGB frame's luma is its channel, and a colour frame's luma
    mixes three rounded channels, whose rounding noise the luma weights scale.
    """
    arr = np.asarray(image)
    if arr.ndim == 3 and arr.shape[2] >= 3:
        channels = arr[:, :, :3]
        step = _value_step(channels)
        if step is None:
            return 0.0
        grey = np.array_equal(channels[:, :, 0], channels[:, :, 1]) and np.array_equal(channels[:, :, 1], channels[:, :, 2])
        weight = 1.0 if grey else float(np.sqrt(sum(w * w for w in LUMA_WEIGHTS)))
        return step * weight / float(np.sqrt(12.0))
    step = _value_step(arr)
    return 0.0 if step is None else step / float(np.sqrt(12.0))


def _effective_sigma(sigma_bg: float, image: np.ndarray, floor: float = 0.0) -> float:
    """The noise to divide by: never below the rounding noise of the data's own value step, nor below the old code's
    absolute floor.

    A dark 8-bit frame's MAD is 0 (over half its pixels share one value), so its rounding noise carries it. A frame
    on no grid, such as a stack or the Rec. 709 luma of a colour photo on the 0..1 scale that solve_phone_photo hands
    the detector, keeps the old floor of ABSOLUTE_NOISE_FLOOR. Since `sigma_bg` from _estimate_background_and_noise is
    never below the old code's estimate, this is never below the old code's max(estimate, ABSOLUTE_NOISE_FLOOR).
    `floor` carries a rounding noise from elsewhere: injection recovery adds synthetic stars that move pixels off
    the frame's grid, and passes the frame's own rounding noise so the injected image is measured as the frame was.
    """
    return max(float(sigma_bg), _quantization_sigma(image), ABSOLUTE_NOISE_FLOOR, float(floor))


def _clipped_spread(values: np.ndarray, step: float = 0.0) -> float:
    """The spread of `values` clipped at CLIP_SIGMAS kept spreads around their median until the kept samples stop
    changing (at most CLIP_PASSES_MAX passes), over CLIPPED_GAUSSIAN_SPREAD so a Gaussian's comes out as its sigma.
    On a grid of `step` the clip is never closer than CLIP_MIN_STEPS steps."""
    values = np.asarray(values, dtype=np.float64)
    kept = values
    for _ in range(CLIP_PASSES_MAX):
        centre, spread = float(np.median(kept)), float(np.std(kept))
        nxt = values[np.abs(values - centre) <= max(CLIP_SIGMAS * spread, CLIP_MIN_STEPS * float(step))]
        if nxt.size == kept.size:
            break
        kept = nxt
    return float(np.std(kept)) / CLIPPED_GAUSSIAN_SPREAD


def _estimate_background_and_noise(
    luma: np.ndarray,
    sky_mask: np.ndarray | None = None,
    *,
    interquartile_only: bool = False,
    smooth: bool = False,
    grouped: bool = False,
) -> tuple[np.ndarray, float]:
    """Estimate smooth local background via fast strided median filtering and MAD noise floor.

    When the MAD is 0 (over half the residuals share one value, as on a dark 8-bit frame), the noise is the larger of
    the interquartile range / 1.349, the old code's fallback, and the spread of the residuals without their top
    percent, so it is never below the old code's estimate. `interquartile_only` keeps the old fallback alone: frame
    registration in stack_video_frames_for_calibration uses it, so a stack and its shifts stay as they were.

    The background is a 7 x 7 median on every `stride`-th pixel, joined by straight lines between those samples. With
    `smooth` it is joined instead by the cubic B-spline whose coefficients are the samples themselves: its weights are
    positive, so it stays within the samples' range, and it has no kinks. The whitened filter (`_detection_statistic`),
    which answers sharp structure, reads the straight lines' kinks as stars: on two 2016 x 1512 frames of noise correlated
    at ratio 3.7 with 300 stars each, the straight lines gave 9 false detections on one and, on the other, raised the
    filter's negative image until the kernel was chosen (250 stars found against 296); the spline gave none and found
    293 and 296, and on 900 x 1300 correlated frames it found within one star of the lines (353 to 363 of 400 at 2.0 px)
    [tested, realsky-4 report].
    The straight lines stay for everything else: the spline's wider reach blurs a black horizon over more rows, where
    both make false detections along the edge (13 against 23 on one such frame, main 24).

    With `grouped`, on a luma that sits on a grid of whole steps (`_value_step`) each 7 x 7 median is the grouped
    median (`_grouped_median_filter`), which does not move in whole steps: on star-free 400 x 600 integer skies the
    plain median's rms error against the true sky was 0.34 to 0.45 codes, against 0.07 to 0.27 for the same skies before
    rounding, and the grouped median's was within 0.042 codes of the latter [tested, realsky-4b report, 36 skies]. The
    noise is then the clipped spread of the residuals from it (`_clipped_spread`), where that is under GRID_NOISE_STEPS
    steps; a noise of more steps, and a luma on no grid, keep the plain median and its MAD. The plain path is measured
    first, and the grid path is tried only where its noise is under GRID_PLAIN_FACTOR times that bound.
    """
    h, w = luma.shape
    mask_bool = np.asarray(sky_mask, dtype=bool) if sky_mask is not None else None
    if mask_bool is not None and np.any(mask_bool):
        sky_med = float(np.median(luma[mask_bool]))
        work_luma = np.where(mask_bool, luma, sky_med)
    else:
        work_luma = luma

    stride = max(1, min(4, min(h, w) // 32))
    small = work_luma[::stride, ::stride]

    def joined(small_bg: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        bg = ndimage.zoom(
            small_bg,
            (h / small_bg.shape[0], w / small_bg.shape[1]),
            order=3 if smooth else 1,
            mode="nearest",
            prefilter=False,
        )[:h, :w]
        residual = work_luma - bg
        return bg, (residual[mask_bool] if mask_bool is not None else residual.ravel())

    bg, valid = joined(ndimage.median_filter(small, size=7, mode="nearest"))
    sigma_bg = _plain_noise(valid, interquartile_only)
    step = _value_step(luma) if grouped else None
    if step is not None and sigma_bg < GRID_PLAIN_FACTOR * GRID_NOISE_STEPS * step:
        grid_bg, grid_valid = joined(_grouped_median_filter(small, step))
        if grid_valid.size > 1:
            grid_sigma = _clipped_spread(grid_valid, step)
            if grid_sigma < GRID_NOISE_STEPS * step:
                return grid_bg, grid_sigma
    return bg, sigma_bg


def _detector_noise_map(
    luma: np.ndarray,
    matched: np.ndarray,
    sky_mask: np.ndarray | None,
    sigma_eff: float,
    tile: int | None = None,
    overlap: int | None = None,
) -> np.ndarray:
    """What the detector divides its matched response by: the response's own spread, tile by tile, never under the
    parent detector's divider for the frame, `sigma_eff` itself, the pixel noise it divided by (the kernel's gain on
    white noise, its L2 norm, is 1 by construction; in floats it is 0.9999999999999998, so a product with it would sit
    one last bit under that divider and move ties between neighbouring peaks [tested, realsky-3 report]).

    So the map only ever raises the divider above the parent's, where the response is measured to be noisier
    (correlated noise, structure), and never lowers it. Near a black clip the clip skews the response and its MAD
    understates its own upper tail: dark 8-bit skies gave up to 1.7 times the parent's false detections with the map
    alone [tested, realsky-3 audit]. A tile that cannot be measured (sky pixels outside clipped flats fill under a
    quarter of it: a sky crushed to black, or ground) takes that divider, so a star on a crushed sky and a lamp on
    black ground are scored as the parent scored them, never against a neighbour's noise or their own wings. Where a
    tile's noise sits at the floor (a flat or quantised sky whose deviations are 0), the divider is the parent's,
    itself never under the data's rounding noise, 0.001 or a caller's `noise_floor` (all in `sigma_eff`). The cost:
    in a frame whose noise varies, the quieter parts are scored as the parent scored them, no better [tested]."""
    return _matched_noise_map(
        matched, sky_mask, floor=float(sigma_eff), tile=tile, overlap=overlap, clipped=_clipped_flats(luma)
    )


def _detection_statistic(
    luma: np.ndarray, residual: np.ndarray, sky_mask: np.ndarray | None, sigma_eff: float, threshold: float,
    limits: tuple[str, ...] = (),
) -> DetectionStatistic:
    """The statistic the detector thresholds on this frame, chosen from measured noise (`_use_whitened`), never from
    what it detects.

    The frame's star is measured (`_star_profile`); without a profile the kernel is used. The kernel reads the residual
    it is given; the whitened filter, built for the measured star, and the patches its covariance is measured on read
    the residual from the background joined by a B-spline (`_estimate_background_and_noise`, `smooth`), whose kinks it
    would otherwise answer. Each response is divided by its own map, measured tile by tile (`_matched_noise_map`): the
    kernel's floored at `sigma_eff` as before (`_detector_noise_map`), the whitened filter's at sigma_eff sqrt(w'Rw),
    with R the conditioned covariance over its mean diagonal (the noise its response has if the pixel noise is
    `sigma_eff` with the measured correlation). Each filter's expected SNR is its response to the measured star over
    the median of its map, and each one's negative-image count at `threshold` is measured (`_negative_count`)."""
    kernel = _build_gaussian_psf_kernel(sigma_px=1.15, radius=3)
    clipped = _clipped_flats(luma)
    matched = ndimage.convolve(residual, kernel, mode="nearest")
    near_clip = "near_black_clip" in limits
    matched_map = _detector_noise_map(luma, matched, sky_mask, sigma_eff)
    matched_snr = matched / matched_map
    profile_stars = _profile_stars(residual, sigma_eff, clipped)
    profile = _star_profile(residual, sigma_eff, clipped, profile_stars)
    # Where the frame has a measured star (`profile`), the kernel's gates take its shares over `STAR_OFFSETS_PX` (so
    # wider stars pass them and narrower stars do not take 1.4 px shares), the 7 x 7 model star `star` keeps all 49
    # pixels (`footprint=False`, so `C^-1 s` differentiates no r = 3.5 step cliff on wide stars), and the whitened
    # filter's gates span +-0.25 px (clamped at PROFILE_MIN_SIGMA_PX) over `STAR_OFFSETS_PX` (a whitened filter's
    # negative surround makes `star / response` increase with star width while correlated noise widens `_star_profile`).
    if profile is not None:
        kernel_stars = [
            _elliptical_gaussian(20, profile.sigma_major_px, profile.sigma_minor_px, profile.angle_rad, dy, dx, footprint=False)
            for dy in STAR_OFFSETS_PX
            for dx in STAR_OFFSETS_PX
        ]
        kernel_peak_share, kernel_box_share = _filter_shares(kernel, kernel_stars)
        model_stars = [
            *kernel_stars,
            *[
                _elliptical_gaussian(20, sa, sb, profile.angle_rad, dy, dx, footprint=False)
                for sa, sb in (
                    (
                        max(PROFILE_MIN_SIGMA_PX, profile.sigma_major_px - 0.25),
                        max(PROFILE_MIN_SIGMA_PX, profile.sigma_minor_px - 0.25),
                    ),
                    (profile.sigma_major_px + 0.25, profile.sigma_minor_px + 0.25),
                )
                for dy in STAR_OFFSETS_PX
                for dx in STAR_OFFSETS_PX
            ],
        ]
    else:
        kernel_peak_share, kernel_box_share = PEAK_GATE_SHARE, BOX_GATE_SHARE
        model_stars = []
    negative_matched = _negative_count(
        residual, matched_snr, matched_map, sigma_eff, threshold, kernel_peak_share, kernel_box_share, sky_mask
    )
    star = (
        _elliptical_gaussian(3, profile.sigma_major_px, profile.sigma_minor_px, profile.angle_rad, footprint=False)
        if profile is not None
        else _model_star_footprint(kernel)
    )
    expected_matched = float(np.sum(kernel * star)) / float(np.median(matched_map))

    def plain(expected_whitened=None, negative_whitened=None, weight=None, patches=0, rating=None) -> DetectionStatistic:
        return DetectionStatistic(
            matched_snr, matched_map, "matched", kernel_peak_share, kernel_box_share, expected_matched, expected_whitened,
            negative_matched, negative_whitened, profile, weight, patches, None, rating,
        )

    if profile is None:
        return plain()
    h, w = residual.shape
    valid = ~clipped
    if sky_mask is not None:
        valid &= np.asarray(sky_mask, dtype=bool)
    interior = np.zeros((h, w), dtype=bool)
    interior[EDGE_MARGIN_PX : h - EDGE_MARGIN_PX, EDGE_MARGIN_PX : w - EDGE_MARGIN_PX] = True
    valid &= interior
    smooth_residual = luma - _estimate_background_and_noise(luma, sky_mask, smooth=True, grouped=True)[0]
    patches = _noise_patches(smooth_residual, valid, sigma_eff)
    shrunk = _shrunk_covariance(patches)
    if shrunk is None:
        return plain(patches=int(patches.shape[0]))
    covariance, weight = shrunk
    whitened = _whitened_filter(covariance, star)
    correlation = covariance / float(np.mean(np.diag(covariance)))
    floor = float(sigma_eff) * math.sqrt(max(float(whitened.ravel() @ correlation @ whitened.ravel()), 0.0))
    response = ndimage.convolve(smooth_residual, whitened, mode="nearest")
    response_map = _matched_noise_map(response, sky_mask, floor=floor, clipped=clipped)
    response_snr = response / response_map
    expected_whitened = float(np.sum(whitened * star)) / float(np.median(response_map))
    peak_share, box_share = _filter_shares(whitened, model_stars)
    negative_whitened = _negative_count(
        residual, response_snr, response_map, sigma_eff, threshold, peak_share, box_share, sky_mask
    )
    rating = _star_rating(
        residual, profile_stars, matched, matched_map, response, response_map, (kernel_peak_share, kernel_box_share),
        (peak_share, box_share),
    )
    if not _use_whitened(rating, negative_matched, negative_whitened, near_clip):
        return plain(expected_whitened, negative_whitened, weight, int(patches.shape[0]), rating)
    return DetectionStatistic(
        response_snr, response_map, "whitened", peak_share, box_share, expected_matched, expected_whitened,
        negative_matched, negative_whitened, profile, weight, int(patches.shape[0]), whitened, rating,
    )


def _all_limits(
    image: np.ndarray, luma: np.ndarray, bg: np.ndarray, sigma_eff: float, sky_mask: np.ndarray | None,
    statistic: DetectionStatistic, *, sigma_bg: float,
) -> tuple[str, ...]:
    """`_noise_limits`; "noise_floor" when a floor set the pixel noise, the measured `sigma_bg` being under it
    (`_effective_sigma`: the data's rounding noise, 0.001, or a caller's floor; FIELD field-8b); and "noise_tail" when
    the used statistic's negative-image count at the threshold is above the stated target over the frame's area
    (FALSE_TARGET_PER_MP). "noise_floor" is reported only, never fed to the statistic's choice as "near_black_clip" is."""
    limits = list(_noise_limits(luma, bg, sigma_eff, sky_mask))
    if float(sigma_eff) > float(sigma_bg):
        limits.append("noise_floor")
    estimate = (statistic.negative_whitened if statistic.name == "whitened" else statistic.negative_matched).figure
    if estimate > FALSE_TARGET_PER_MP * luma.size / 1e6:
        limits.append("noise_tail")
    return tuple(limits)


def _measure_field(
    image: np.ndarray, sky_mask: np.ndarray | None, snr_threshold: float, noise_floor: float, key: str
) -> DetectionField:
    """The measures both functions take before any peak, in the order they took them."""
    luma = _to_luma_2d(image)
    h, w = luma.shape
    if h < 12 or w < 12:
        return DetectionField(key, False)
    bg, sigma_bg = _estimate_background_and_noise(luma, sky_mask, grouped=True)
    residual = luma - bg
    max_res = float(np.max(residual))
    if max_res <= 1e-5 or (sigma_bg <= 1e-6 and max_res <= 1e-3):
        return DetectionField(key, False)
    sigma_eff = _effective_sigma(sigma_bg, image, noise_floor)
    limits = _noise_limits(luma, bg, sigma_eff, sky_mask)
    statistic = _detection_statistic(luma, residual, sky_mask, sigma_eff, float(snr_threshold), limits)
    mask_bool = np.asarray(sky_mask, dtype=bool) if sky_mask is not None else None
    cores = tuple(_star_cores(luma, residual, sigma_eff, mask_bool))
    measures = _frame_measures(statistic, _all_limits(image, luma, bg, sigma_eff, sky_mask, statistic, sigma_bg=sigma_bg))
    return DetectionField(key, True, residual, sigma_eff, statistic, cores, measures)


# ---- The comparison


def _same(a, b, path: str = "") -> list[str]:
    """Where a and b differ, to the bit: arrays by type, shape and bytes, floats by their eight bytes, records field by
    field; empty when they are the same."""
    if type(a) is not type(b):
        return [f"{path}: {type(a).__name__} against {type(b).__name__}"]
    if isinstance(a, np.ndarray):
        same = a.dtype == b.dtype and a.shape == b.shape and np.ascontiguousarray(a).tobytes() == np.ascontiguousarray(b).tobytes()
        return [] if same else [f"{path}: arrays differ"]
    if isinstance(a, (float, np.floating)):
        return [] if struct.pack("<d", float(a)) == struct.pack("<d", float(b)) else [f"{path}: {a!r} against {b!r}"]
    if dataclasses.is_dataclass(a):
        return [d for f in dataclasses.fields(a) for d in _same(getattr(a, f.name), getattr(b, f.name), f"{path}.{f.name}")]
    if hasattr(a, "model_dump"):
        return _same(a.model_dump(), b.model_dump(), path)
    if isinstance(a, dict):
        if a.keys() != b.keys():
            return [f"{path}: keys differ"]
        return [d for k in a for d in _same(a[k], b[k], f"{path}[{k}]")]
    if isinstance(a, (tuple, list)):
        if len(a) != len(b):
            return [f"{path}: {len(a)} items against {len(b)}"]
        return [d for i, (x, y) in enumerate(zip(a, b)) for d in _same(x, y, f"{path}[{i}]")]
    return [] if a == b else [f"{path}: {a!r} against {b!r}"]


# ---- Built frames [simulated], one of each kind the field branches on


def _stars(rng: np.random.Generator, shape: tuple[int, int], count: int, sigma: float, peak: tuple[float, float]) -> np.ndarray:
    h, w = shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    out = np.zeros(shape)
    for _ in range(count):
        y, x = rng.uniform(4, h - 4), rng.uniform(4, w - 4)
        out += rng.uniform(*peak) * np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2.0 * sigma * sigma))
    return out


def _sky(seed: int, *, shape=(192, 192), sky=30.0, noise=2.5, count=60, sigma=1.3, peak=(8.0, 160.0)) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return sky + noise * rng.normal(size=shape) + _stars(rng, shape, count, sigma, peak)


def _codes(values: np.ndarray) -> np.ndarray:
    return np.clip(np.rint(values), 0, 255).astype(np.uint8)


def frame(kind: str, seed: int) -> tuple[np.ndarray, np.ndarray | None, dict]:
    """(image, sky mask, settings) of one kind of frame."""
    if kind == "codes":  # 8-bit codes: the grid path, the grouped background and the clipped spread
        return _codes(_sky(seed)), None, {}
    if kind == "codes_float":  # the same codes as float64, as the clip job's luma
        return _codes(_sky(seed)).astype(np.float64), None, {}
    if kind == "unit_scale":  # codes over 255, a grid of 1/255, with a caller's floor
        return _codes(_sky(seed)) / 255.0, None, {"noise_floor": 1.0 / 255.0 / math.sqrt(12.0)}
    if kind == "off_grid":  # floats on no grid: the plain path
        return _sky(seed), None, {}
    if kind == "gate":  # a luma less its smoothing at the gate's threshold and floor, as the clip's gate searches it
        luma = _codes(_sky(seed)).astype(np.float64)
        return luma - ndimage.gaussian_filter(luma, 2.0), None, {"snr_threshold": 5.0, "noise_floor": 0.2018}
    if kind == "colour":  # three channels: the rounding noise from the channels
        rng = np.random.default_rng(seed)
        base = _sky(seed)
        return np.stack([_codes(base * f + rng.normal(0.0, 0.7, base.shape)) for f in (0.9, 1.0, 1.1)], axis=-1), None, {}
    if kind == "masked":  # a sky mask over the upper part
        mask = np.zeros((192, 192), dtype=bool)
        mask[:130] = True
        return _codes(_sky(seed)), mask, {}
    if kind == "near_black":  # a sky a little over the black clip
        return _codes(_sky(seed, sky=1.0, noise=1.2)), None, {}
    if kind == "saturated":  # bright stars clipped at 255: clipped cores and flats
        return _codes(_sky(seed, peak=(60.0, 600.0), count=40)), None, {}
    if kind == "wide":  # wide stars
        return _codes(_sky(seed, sigma=2.4)), None, {}
    if kind == "quiet":  # a sky quieter than its steps: the handed value step sets the pixel noise
        return _codes(_sky(seed, noise=0.15)), None, {}
    if kind == "sparse":  # too few stars for a profile: the kernel alone
        return _codes(_sky(seed, count=3)), None, {}
    if kind == "tiny":  # under 12 px a side: nothing searched
        return _codes(_sky(seed, shape=(10, 10), count=1)), None, {}
    if kind == "flat":  # one value everywhere: nothing above the background
        return np.full((64, 64), 40, dtype=np.uint8), None, {}
    raise ValueError(kind)


KINDS = ["codes", "codes_float", "unit_scale", "off_grid", "gate", "colour", "masked", "near_black", "quiet", "saturated",
         "wide", "sparse", "tiny", "flat"]


def _both(kind: str, seed: int):
    image, mask, kw = frame(kind, seed)
    threshold = kw.get("snr_threshold", detector.DETECTION_THRESHOLD)
    floor = kw.get("noise_floor", 0.0)
    new = detector.detection_field(image, mask, threshold, floor)
    old = _measure_field(image, mask, threshold, floor, detector._field_key(image, mask, threshold, floor))
    return image, mask, threshold, floor, new, old


@pytest.mark.parametrize("kind", KINDS)
def test_each_field_is_the_reference_field_to_the_bit(kind: str) -> None:
    for seed in (1, 2):
        *_, new, old = _both(kind, seed)
        assert _same(new, old) == [], (kind, seed)


@pytest.mark.parametrize("kind", KINDS)
def test_each_field_gives_the_reference_lists_to_the_bit(kind: str) -> None:
    image, mask, threshold, floor, new, old = _both(kind, 3)
    found = detector.detect_point_sources(image, mask, threshold, noise_floor=floor, field=new)
    assert _same(found, detector.detect_point_sources(image, mask, threshold, noise_floor=floor, field=old)) == []
    points = [(d.x_px, d.y_px) for d in found]
    if points:
        kw = {"sky_mask": mask, "snr_threshold": threshold, "noise_floor": floor}
        verified = detector.verify_candidates_on_original_pixels(image, points, field=new, **kw)
        assert _same(verified, detector.verify_candidates_on_original_pixels(image, points, field=old, **kw)) == []


def test_the_frames_reach_every_branch_they_are_built_for() -> None:
    """The kinds are what they claim, so the comparisons above cover each path."""
    fields = {kind: _both(kind, 1)[4] for kind in KINDS}
    assert not fields["tiny"].searched and not fields["flat"].searched
    assert all(fields[k].searched for k in KINDS if k not in ("tiny", "flat"))
    assert _value_step(frame("codes", 1)[0]) == 1.0 and _value_step(frame("off_grid", 1)[0]) is None
    assert fields["codes"].statistic.profile is not None and fields["sparse"].statistic.profile is None
    assert {fields[k].statistic.name for k in KINDS if fields[k].searched} == {"matched", "whitened"}
    assert "near_black_clip" in fields["near_black"].measures.noise_limits
    assert "noise_floor" in fields["quiet"].measures.noise_limits
    assert fields["saturated"].cores


@settings(max_examples=30, deadline=None)
@given(seed=st.integers(0, 2**20), kind=st.sampled_from([k for k in KINDS if k not in ("tiny", "flat")]))
def test_any_seeded_frame_gives_the_reference_field(seed: int, kind: str) -> None:
    *_, new, old = _both(kind, seed)
    assert _same(new, old) == []


@pytest.mark.parametrize("values, step", [
    (np.array([3.0]), 0.0),
    (np.array([2.0, 5.0]), 0.0),
    (np.array([1.0, 1.0, 1.0, 9.0]), 1.0),
    (np.full(50, 7.0), 1.0),
    (np.r_[np.zeros(40), np.ones(39), 30.0], 1.0),
    (np.random.default_rng(5).normal(0.0, 1.0, 4001), 0.0),
    (np.random.default_rng(6).normal(0.0, 0.3, 4000).round(), 1.0),
    (np.r_[np.random.default_rng(7).normal(0.0, 1.0, 999), 40.0, -35.0, 80.0], 0.25),
    (np.array([]), 0.0),
    (np.array([1.0, np.nan, 2.0]), 0.0),
    (np.array([1.0, np.inf, 2.0, 3.0]), 0.0),
    (np.r_[np.zeros(30), -np.zeros(31), np.random.default_rng(8).normal(0.0, 0.5, 60).round(), 7.0], 0.0),
    (np.r_[-np.zeros(25), np.zeros(25), np.full(10, 0.5), np.full(10, -0.5), 4.0], 0.25),
])
def test_the_clipped_spread_is_the_references_to_the_bit(values: np.ndarray, step: float) -> None:
    # numpy warns of an empty or non-finite sample on both sides alike
    with np.errstate(all="ignore"), warnings.catch_warnings():
        warnings.simplefilter("ignore")
        assert _same(detector._clipped_spread(values, step), _clipped_spread(values, step)) == []


# ---- Each value measured once (the cause of the time; these failed before the unit)


def _count(monkeypatch: pytest.MonkeyPatch, owner, name: str) -> list[int]:
    calls = [0]
    real = getattr(owner, name)

    def counted(*args, **kwargs):
        calls[0] += 1
        return real(*args, **kwargs)

    monkeypatch.setattr(owner, name, counted)
    return calls


def test_a_field_measures_the_lumas_value_step_once(monkeypatch: pytest.MonkeyPatch) -> None:
    image = frame("codes", 1)[0]
    calls = _count(monkeypatch, detector, "_value_step")
    detector.detection_field(image)
    assert calls[0] == 1


def test_a_field_measures_its_clipped_flats_once(monkeypatch: pytest.MonkeyPatch) -> None:
    image = frame("codes", 1)[0]
    calls = _count(monkeypatch, detector, "_clipped_flats")
    detector.detection_field(image)
    assert calls[0] == 1


def test_a_field_measures_its_noise_limits_once(monkeypatch: pytest.MonkeyPatch) -> None:
    image = frame("codes", 1)[0]
    calls = _count(monkeypatch, detector, "_noise_limits")
    detector.detection_field(image)
    assert calls[0] == 1


def test_a_field_takes_the_strided_lumas_medians_once(monkeypatch: pytest.MonkeyPatch) -> None:
    """The plain and the grouped 7 x 7 median of the strided luma, for the background and the smooth background."""
    image = frame("codes", 1)[0]
    assert detector.detection_field(image).statistic.profile is not None
    calls = _count(monkeypatch, detector.ndimage, "median_filter")
    detector.detection_field(image)
    assert calls[0] == 2


def test_the_clipped_spread_sorts_once_and_takes_no_median(monkeypatch: pytest.MonkeyPatch) -> None:
    values = np.random.default_rng(6).normal(0.0, 0.3, 4000).round() + np.r_[np.zeros(3990), np.full(10, 9.0)]
    calls = _count(monkeypatch, detector.np, "median")
    detector._clipped_spread(values, 1.0)
    assert calls[0] == 0


def test_a_kept_median_is_handed_out_only_for_the_same_strided_luma() -> None:
    luma = frame("codes", 1)[0].astype(np.float64)
    once = detector._LumaMeasures(luma)
    first = once.median("plain", luma[::4, ::4], lambda: ndimage.median_filter(luma[::4, ::4], size=7, mode="nearest"))
    other = luma[::4, ::4] + 1.0
    made = once.median("plain", other, lambda: ndimage.median_filter(other, size=7, mode="nearest"))
    assert _same(made, ndimage.median_filter(other, size=7, mode="nearest")) == []
    assert _same(first, made) != []


def test_measures_of_another_luma_are_not_read() -> None:
    luma = frame("codes", 1)[0].astype(np.float64)
    other = frame("codes", 2)[0] / 255.0  # on another grid, so its own value step is not the first one's
    once = detector._LumaMeasures(luma)
    detector._estimate_background_and_noise(luma, grouped=True, measures=once)
    got = detector._estimate_background_and_noise(other, grouped=True, measures=once)
    assert _same(got, _estimate_background_and_noise(other, grouped=True)) == []


def _sorted_runs(seed: int):
    """Sorted samples with ties on a grid, and runs of them of odd and even length."""
    rng = np.random.default_rng(seed)
    order = np.sort(np.round(rng.normal(0.0, 3.0, 301) * 4.0) / 4.0)
    for lo, hi in ((0, 301), (0, 300), (7, 8), (7, 9), (100, 251), (100, 250), (3, 6)):
        yield order, lo, hi


@pytest.mark.parametrize("seed", [1, 2, 3])
def test_a_runs_median_is_numpys_median_of_it(seed: int) -> None:
    """The same value to the bit but for a zero's sign: a sort and a partition may place -0.0 and 0.0 either way round
    (on Linux they did, on macOS not), and adding 0.0 makes either zero 0.0. The clipped spread never reads that
    sign (the next test's signed zeros)."""
    for order, lo, hi in _sorted_runs(seed):
        shuffled = np.random.default_rng(seed).permutation(order[lo:hi])
        assert _same(detector._run_median(order, lo, hi) + 0.0, float(np.median(shuffled)) + 0.0) == [], (lo, hi)


@pytest.mark.parametrize("seed", [1, 2, 3])
def test_the_run_within_a_bound_is_the_masks_own(seed: int) -> None:
    """Every sample the mask keeps and none other, with bounds that fall exactly on a sample's distance."""
    for order, lo, hi in _sorted_runs(seed):
        for centre in (float(order[(lo + hi) // 2]), float(np.mean(order[lo:lo + 2])), float(order[0]) - 1.0):
            for bound in (0.0, 0.25, 1.0, 2.75, float(abs(order[lo] - centre)), 50.0):
                kept = np.flatnonzero(np.abs(order - centre) <= bound)
                want = (int(kept[0]), int(kept[-1]) + 1) if kept.size else None
                first, end = detector._run_within(order, centre, bound)
                assert (want is None and end <= first) or (first, end) == want, (centre, bound)
