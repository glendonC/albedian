"""principal-point-second-fit-one: a refused pose's kept look made again with the principal point freed.

The fit kept the principal point at the frame's centre. On rp-b-21 the right pose's looks were refused at 3.26 to 4.11
px against the gate's 3.0, and the same looks with the principal point freed passed at 2.24 to 2.63 px, the gate
untouched. Only when a pose's own looks (the first association's and the grown one's) are all refused, and the look it
kept trained on at least 16 pairs, is that look made again on the same pairs with the principal point freed (within 3
percent of the long side, from 16 pairs, in the training fit, the dual-path fit and the polish), and taken only when
the unchanged gate passes it. These tests draw real tile stars through a camera with a decentred lens, which the
radial fit alone cannot follow, and stub the looks where only the order of the looks is tested.
"""
from __future__ import annotations

from dataclasses import replace
import math
from typing import Any

import numpy as np
import pytest

from services.science import phone_photo_solver as pps
from services.science.wcs_models import FrameMeasures, SourceDetection

WIDTH, HEIGHT = 4032, 3024
FOV_DEG = 75.0
ASSET, SHA = "src_ppsecond01", "f" * 64


def _camera(p1: float = 0.0, k1: float = -0.05) -> pps.PhoneCameraWCS:
    forward = pps._radec_to_vec_batch(np.array([84.0]), np.array([-2.0]))[0]
    right = np.cross(np.array([0.0, 0.0, 1.0]), forward)
    right /= np.linalg.norm(right)
    down = np.cross(forward, right)
    c, s = math.cos(math.radians(17.0)), math.sin(math.radians(17.0))
    rot = np.array([c * right + s * down, -s * right + c * down, forward])
    return pps.PhoneCameraWCS.from_rotation_and_intrinsics(
        rot_matrix=rot, fov_diagonal_deg=FOV_DEG, width=WIDTH, height=HEIGHT, k1=k1, p1=p1,
    )


def _sky(p1: float, pool: int = 85) -> tuple[list[SourceDetection], list[tuple[SourceDetection, float, float]]]:
    """The tile stars to V 6.5 drawn through `_camera(p1)`, 0.25 px from where it puts them, the `pool` brightest, and
    each with its own star."""
    tiles = pps._get_tile_index()
    _, ra, dec, mag = tiles.query_bright(v_limit=6.5, max_stars=8000, epoch_jyear=tiles.epoch_jyear)
    px, py = _camera(p1).world_to_pixel_batch(ra, dec)
    inside = np.isfinite(px) & (px > 12.0) & (px < WIDTH - 12.0) & (py > 12.0) & (py < HEIGHT - 12.0)
    rng = np.random.default_rng(5)
    noise = rng.normal(0.0, 0.25, size=(int(inside.sum()), 2))
    rows = []
    for x, y, m, r, d, n in zip(px[inside], py[inside], np.asarray(mag)[inside], ra[inside], dec[inside], noise):
        det = SourceDetection(
            x_px=float(x + n[0]) + 0.37, y_px=float(y + n[1]) + 0.41, flux=float(4000.0 * 10 ** (-0.4 * m)), snr=30.0,
            fwhm_px=2.5, centroid_uncertainty_px=0.1, asset_id=ASSET, frame=FrameMeasures(),
        )
        rows.append((det, float(r), float(d)))
    rows.sort(key=lambda row: -row[0].flux)
    rows = rows[:pool]
    return [row[0] for row in rows], rows


def _start(pairs: list[tuple[SourceDetection, float, float]]) -> pps.PhoneCameraWCS:
    """A search's pose: the centred camera with no tangential term fitted rigidly (attitude and field) to the stars."""
    return pps._refine_phone_camera_wcs(_camera(), pairs, fit_distortion=False)


def _look(start: pps.PhoneCameraWCS, dets: list[SourceDetection]) -> Any:
    tiles = pps._get_tile_index()
    return pps._look_at_pose(
        start, catalog_stars=None, tile_index=tiles, epoch_jyear=tiles.epoch_jyear, sky_frame=None, whole_sky=False,
        width=WIDTH, height=HEIGHT, eval_pool=dets, sky_fraction=1.0, _preset_initial_radius_px=None,
        _preset_initial_wcs=None,
    )


def _spying(monkeypatch: pytest.MonkeyPatch) -> list[tuple[bool, bool, int]]:
    """Each look as (principal point freed, passed, training pairs)."""
    seen: list[tuple[bool, bool, int]] = []
    real = pps._held_out_look

    def look(*args: Any, **kwargs: Any) -> Any:
        out = real(*args, **kwargs)
        seen.append((bool(kwargs.get("free_principal_point", False)), bool(out.passed_gate), len(out.train_tuples)))
        return out

    monkeypatch.setattr(pps, "_held_out_look", look)
    return seen


def test_the_second_fit_starts_at_sixteen_pairs_within_three_percent_and_the_gate_is_unchanged() -> None:
    assert pps.PRINCIPAL_POINT_MIN_PAIRS == 16
    assert pps.PRINCIPAL_POINT_RANGE_FRACTION == 0.03
    assert pps.PRINCIPAL_POINT_REG_WEIGHT == 0.02
    assert pps.MAX_HELD_OUT_MEDIAN_PX == 3.0
    assert pps.MAX_HELD_OUT_P95_PX == 5.5
    assert pps.MIN_HELD_OUT_INLIERS == 6
    assert pps.MAX_DUAL_PATH_DISAGREEMENT_PX == 2.5
    assert pps.MIN_COINCIDENCE_LOG_ODDS == 18.0


def test_a_decentred_lens_refused_by_the_radial_fit_passes_with_the_principal_point_freed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dets, pairs = _sky(p1=0.008)
    seen = _spying(monkeypatch)
    looked = _look(_start(pairs), dets)
    # The radial fit's look is refused; the same look made again with the principal point freed passes
    assert seen[0] == (False, False, seen[0][2]) and seen[0][2] >= pps.PRINCIPAL_POINT_MIN_PAIRS
    assert seen[-1] == (True, True, seen[0][2])
    look = looked.look
    assert look.passed_gate and look.free_principal_point
    residuals = np.array(look.held_out_residuals_all)
    assert float(np.median(residuals)) <= pps.MAX_HELD_OUT_MEDIAN_PX
    assert int(np.sum(residuals <= look.gate_px)) >= pps.MIN_HELD_OUT_INLIERS
    # The reported fit's principal point has moved off the centre, and no farther than the reach from it
    reach = pps.PRINCIPAL_POINT_RANGE_FRACTION * max(WIDTH, HEIGHT)
    off_x = look.refined_wcs.crpix_x - (WIDTH - 1) / 2.0
    off_y = look.refined_wcs.crpix_y - (HEIGHT - 1) / 2.0
    assert math.hypot(off_x, off_y) > 10.0
    assert abs(off_x) <= reach + 1e-6 and abs(off_y) <= reach + 1e-6
    # Without the second fit the pose is refused
    monkeypatch.setattr(pps, "PRINCIPAL_POINT_MIN_PAIRS", 10**6)
    assert not _look(_start(pairs), dets).look.passed_gate


def test_a_look_that_passes_is_made_once_and_keeps_the_centre(monkeypatch: pytest.MonkeyPatch) -> None:
    dets, pairs = _sky(p1=0.0)
    seen = _spying(monkeypatch)
    looked = _look(_start(pairs), dets)
    assert looked.look.passed_gate and not looked.look.free_principal_point
    assert [free for free, _, _ in seen] == [False]
    assert looked.look.refined_wcs.crpix_x == (WIDTH - 1) / 2.0
    assert looked.look.refined_wcs.crpix_y == (HEIGHT - 1) / 2.0


def test_a_refused_look_is_made_again_from_the_floor_and_not_below_it(monkeypatch: pytest.MonkeyPatch) -> None:
    dets, pairs = _sky(p1=0.008)
    seen = _spying(monkeypatch)
    _look(_start(pairs), dets)
    trained = seen[0][2]
    for floor, again in ((trained, True), (trained + 1, False)):
        seen.clear()
        monkeypatch.setattr(pps, "PRINCIPAL_POINT_MIN_PAIRS", floor)
        looked = _look(_start(pairs), dets)
        assert any(free for free, _, _ in seen) is again, (floor, seen)
        assert looked.look.free_principal_point is again


def test_a_second_fit_the_gate_refuses_leaves_the_pose_as_it_was(monkeypatch: pytest.MonkeyPatch) -> None:
    # A lens decentred past what the principal point can follow: both fits refused, the radial fit's look kept
    dets, pairs = _sky(p1=0.03)
    seen = _spying(monkeypatch)
    looked = _look(_start(pairs), dets)
    assert any(free for free, _, _ in seen) and not any(passed for _, passed, _ in seen)
    assert not looked.look.passed_gate and not looked.look.free_principal_point
    monkeypatch.setattr(pps, "PRINCIPAL_POINT_MIN_PAIRS", 10**6)
    without = _look(_start(pairs), dets).look
    assert without.held_out_residuals_all == looked.look.held_out_residuals_all
    assert without.refined_wcs == looked.look.refined_wcs


def test_the_fit_keeps_the_centre_unless_freed_and_fits_the_point_only_from_sixteen_pairs() -> None:
    _, pairs = _sky(p1=0.008)
    start = replace(_camera(), crpix_x=(WIDTH - 1) / 2.0 + 30.0, crpix_y=(HEIGHT - 1) / 2.0 - 20.0)
    centre = ((WIDTH - 1) / 2.0, (HEIGHT - 1) / 2.0)
    # Not freed: the centre, as the fit always made it, whatever the start's principal point
    for n, dist in ((40, True), (40, False), (15, True)):
        fit = pps._refine_phone_camera_wcs(start, pairs[:n], fit_distortion=dist)
        assert (fit.crpix_x, fit.crpix_y) == centre
    # Freed: the start's own principal point in a rigid fit and in a fit of fewer than 16 pairs
    for n, dist in ((40, False), (15, True)):
        fit = pps._refine_phone_camera_wcs(start, pairs[:n], fit_distortion=dist, free_principal_point=True)
        assert (fit.crpix_x, fit.crpix_y) == pytest.approx((start.crpix_x, start.crpix_y), abs=1e-9)
    # Freed, from 16 pairs fitting distortion: the point is fitted, within 3 percent of the long side of the start's
    reach = 0.03 * max(WIDTH, HEIGHT)
    fit = pps._refine_phone_camera_wcs(start, pairs[:16], fit_distortion=True, free_principal_point=True)
    moved = (fit.crpix_x - start.crpix_x, fit.crpix_y - start.crpix_y)
    assert math.hypot(*moved) > 1.0
    assert abs(moved[0]) <= reach + 1e-6 and abs(moved[1]) <= reach + 1e-6


def test_the_principal_point_is_fitted_within_its_reach_and_held_toward_the_start(monkeypatch: pytest.MonkeyPatch) -> None:
    _, pairs = _sky(p1=0.008)
    start = _camera()
    calls: list[dict[str, Any]] = []
    real = pps.optimize.least_squares

    def spy(fun: Any, x0: np.ndarray, **kwargs: Any) -> Any:
        calls.append({"x0": np.array(x0), "lb": np.array(kwargs["bounds"][0]), "ub": np.array(kwargs["bounds"][1]),
                      "residual_count": int(np.asarray(fun(np.array(x0))).size)})
        return real(fun, x0, **kwargs)

    monkeypatch.setattr(pps.optimize, "least_squares", spy)
    pps._refine_phone_camera_wcs(start, pairs[:20], fit_distortion=True, free_principal_point=True)
    pps._refine_phone_camera_wcs(start, pairs[:20], fit_distortion=True)
    freed, radial = calls
    reach = 0.03 * max(WIDTH, HEIGHT)
    assert freed["x0"].size == 8 and radial["x0"].size == 6
    assert freed["lb"][6:] == pytest.approx([-reach, -reach]) and freed["ub"][6:] == pytest.approx([reach, reach])
    np.testing.assert_array_equal(freed["lb"][:6], radial["lb"])
    np.testing.assert_array_equal(freed["ub"][:6], radial["ub"])
    # Two more residuals, the pull toward the start's point: 0.02 per pixel
    assert freed["residual_count"] == radial["residual_count"] + 2


def test_a_name_on_the_freed_fit_is_checked_by_the_same_recipe(monkeypatch: pytest.MonkeyPatch) -> None:
    dets, pairs = _sky(p1=0.008)
    look = _look(_start(pairs), dets).look
    assert look.free_principal_point

    def same(a: pps.PhoneCameraWCS, b: pps.PhoneCameraWCS) -> bool:
        return (a.crpix_x, a.crpix_y, a.focal_px, a.dist_k1, a.dist_k2, a.cam_rotation) == (
            b.crpix_x, b.crpix_y, b.focal_px, b.dist_k1, b.dist_k2, b.cam_rotation)

    assert same(pps._train_fit(look.start_wcs, look.train_tuples, free_principal_point=True), look.trained_wcs)
    assert same(pps._polish_fit(look.trained_wcs, look.polish_pairs, free_principal_point=True), look.refined_wcs)
    freed: list[bool] = []
    real = pps._refine_phone_camera_wcs

    def spy(*args: Any, **kwargs: Any) -> Any:
        freed.append(bool(kwargs.get("free_principal_point", False)))
        return real(*args, **kwargs)

    monkeypatch.setattr(pps, "_refine_phone_camera_wcs", spy)
    pps._fit_without(look, look.train_tuples[0][0])
    assert freed and all(freed)


# The order of the looks, with the looks stubbed: (first pairs, grown pairs, first look's (passed, training pairs),
# grown look's) -> which look the pose keeps and which pairs the second fit is made on, if any
def _stub_look(passed: bool, trained: int, pairs: list[Any], free: bool) -> Any:
    det = SourceDetection(x_px=1.0, y_px=1.0, flux=1.0, snr=1.0, fwhm_px=2.0, centroid_uncertainty_px=0.1,
                          asset_id=ASSET, frame=FrameMeasures())
    wcs = _camera()
    return pps._HeldOutLook(
        passed_gate=passed, log_odds=0.0, all_pairs=list(pairs), gate_px=3.0, refined_wcs=wcs, held_out_tuples=[],
        held_out_residuals_all=[], refined_on_ids=set(), train_det_ids=set(), train_tuples=[(det, 0.0, 0.0)] * trained,
        start_wcs=wcs, trained_wcs=wcs, polish_pairs=[], free_principal_point=free,
    )


@pytest.mark.parametrize(
    ("first", "grown", "outcomes", "kept", "again_on"),
    [
        # First refused on 20 training pairs, no growth: made again on the first pairs, kept when it passes
        (8, 8, {"first": (False, 20), "again": (True, 20)}, "again", "first"),
        # First refused, grown refused having trained on more: made again on the grown pairs (principal-point-near-one)
        (8, 12, {"first": (False, 20), "grown": (False, 30), "again": (True, 30)}, "again", "grown"),
        # The same, the first having trained on 6 and the grown on 20 (rp-a-04's shape): made again on the grown pairs
        (8, 12, {"first": (False, 6), "grown": (False, 20), "again": (True, 20)}, "again", "grown"),
        # The grown look short of 16 and the first shorter: no second fit
        (8, 12, {"first": (False, 6), "grown": (False, 15)}, "first", None),
        # The grown look trained on no more than the first: the first's own pairs
        (8, 12, {"first": (False, 20), "grown": (False, 20), "again": (True, 20)}, "again", "first"),
        (8, 12, {"first": (False, 24), "grown": (False, 18), "again": (True, 24)}, "again", "first"),
        # The second fit of the grown pairs refused: the pose keeps its first look
        (8, 12, {"first": (False, 6), "grown": (False, 20), "again": (False, 20)}, "first", "grown"),
        # Too few first pairs to look at, grown refused: the grown look is kept and made again on the grown pairs
        (4, 12, {"grown": (False, 30), "again": (True, 30)}, "again", "grown"),
        # First refused, grown passes: the grown look, no second fit
        (8, 12, {"first": (False, 20), "grown": (True, 30)}, "grown", None),
        # A first look that passes: no growth and no second fit
        (8, 12, {"first": (True, 20)}, "first", None),
        # Refused on 15 training pairs: no second fit
        (8, 8, {"first": (False, 15)}, "first", None),
        # The second fit refused: the pose keeps its own look
        (8, 8, {"first": (False, 20), "again": (False, 20)}, "first", "first"),
    ],
)
def test_only_a_refused_kept_look_trained_on_sixteen_is_made_again(
    monkeypatch: pytest.MonkeyPatch, first: int, grown: int, outcomes: dict[str, tuple[bool, int]], kept: str,
    again_on: str | None,
) -> None:
    first_pairs = [(i, i, 1.0) for i in range(first)]
    grown_pairs = [(i, i, 1.0) for i in range(grown)]
    monkeypatch.setattr(pps, "_associate_detections", lambda *args, **kwargs: (list(first_pairs), 50))
    monkeypatch.setattr(pps, "_grow_first_association", lambda *args, **kwargs: list(grown_pairs))
    made: dict[str, Any] = {}
    calls: list[tuple[str, int]] = []

    def look(initial_wcs: Any, pairs: list[Any], *args: Any, free_principal_point: bool = False) -> Any:
        name = "again" if free_principal_point else ("first" if "first" not in made and pairs == first_pairs else "grown")
        calls.append((name, len(pairs)))
        passed, trained = outcomes[name]
        made[name] = _stub_look(passed, trained, pairs, free_principal_point)
        return made[name]

    monkeypatch.setattr(pps, "_held_out_look", look)
    tiles = pps._get_tile_index()
    looked = pps._look_at_pose(
        _camera(), catalog_stars=None, tile_index=tiles, epoch_jyear=tiles.epoch_jyear, sky_frame=None,
        whole_sky=False, width=WIDTH, height=HEIGHT, eval_pool=[], sky_fraction=1.0, _preset_initial_radius_px=None,
        _preset_initial_wcs=None,
    )
    assert looked.look is made[kept]
    again = [n for name, n in calls if name == "again"]
    if again_on is None:
        assert again == []
    else:
        assert again == [len(first_pairs if again_on == "first" else grown_pairs)]

from hypothesis import given, settings, strategies as st  # noqa: E402
@settings(max_examples=60, deadline=None)
@given(first_trained=st.integers(3, 40), grown_trained=st.integers(3, 40))
def test_property_the_second_fit_is_made_on_the_refused_look_that_trained_on_the_most_pairs_and_only_from_sixteen(
    first_trained: int, grown_trained: int,
) -> None:
    with pytest.MonkeyPatch.context() as monkeypatch:
        first_pairs = [(i, i, 1.0) for i in range(8)]
        grown_pairs = [(i, i, 1.0) for i in range(12)]
        monkeypatch.setattr(pps, "_associate_detections", lambda *args, **kwargs: (list(first_pairs), 50))
        monkeypatch.setattr(pps, "_grow_first_association", lambda *args, **kwargs: list(grown_pairs))
        calls: list[int] = []
        def look(initial_wcs: Any, pairs: list[Any], *args: Any, free_principal_point: bool = False) -> Any:
            if free_principal_point:
                calls.append(len(pairs))
                return _stub_look(False, 99, pairs, True)
            return _stub_look(False, first_trained if pairs == first_pairs else grown_trained, pairs, False)
        monkeypatch.setattr(pps, "_held_out_look", look)
        tiles = pps._get_tile_index()
        pps._look_at_pose(
            _camera(), catalog_stars=None, tile_index=tiles, epoch_jyear=tiles.epoch_jyear, sky_frame=None,
            whole_sky=False, width=WIDTH, height=HEIGHT, eval_pool=[], sky_fraction=1.0, _preset_initial_radius_px=None,
            _preset_initial_wcs=None,
        )
    best = max(first_trained, grown_trained)
    if best < pps.PRINCIPAL_POINT_MIN_PAIRS:
        assert calls == []
    else:
        assert calls == [len(grown_pairs) if grown_trained > first_trained else len(first_pairs)]
