"""blind-verify-one: the sweep compares its poses by the ranked pool against every tile star to V 6.0.
The sweep kept a pose only where its count of the 24 triangle detections within 0.42 deg of the blind catalog's 400
stars was 1.5 times the best of any pose over 5 deg away. The 400 stars end at V 3.8, a frame holds 25 to 60 of them and
the 24 detections lie on about 10, so a right pose scored 10 or 11 against 8 of chance and was refused (rp-a-04, rp-a-06).
The poses are now compared again by the first 65 detections against every tile star to V 6.0. The 1.5 times, the 5 deg,
the floor of 7 and the gate that follows are the ones they were; these tests hold them to it.
"""
from __future__ import annotations
import math
from typing import Any
import numpy as np
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from scipy.spatial import cKDTree
from services.science import phone_photo_solver as pps
from tests.science.test_blind_sweep import ASSET, HEIGHT, TRUE_FOV_DEG, WIDTH, _camera, _sky, _solve, _wrong_sky
def _tree() -> Any:
    tiles = pps._get_tile_index()
    return cKDTree(pps._blind_verify_vectors(tiles, tiles.epoch_jyear))
def _sweep_poses(
    monkeypatch: pytest.MonkeyPatch, dets: list, given_poses: list[tuple[int, Any]], verify: bool
) -> list[Any]:
    """The sweep with each field's best given as (the search's count, a camera or None), the rest scoring 0."""
    queue = iter(given_poses + [(0, None)] * 60)
    monkeypatch.setattr(pps, "_blind_best_pose", lambda *args, **kwargs: next(queue))
    tiles = pps._get_tile_index()
    ra, dec = pps._blind_search_catalog(tiles, tiles.epoch_jyear)
    extra = {"verify_vectors": pps._blind_verify_vectors(tiles, tiles.epoch_jyear)} if verify else {}
    return pps._blind_sweep_poses(dets, WIDTH, HEIGHT, ra, dec, (TRUE_FOV_DEG, "brown-conrady"), None, 0, **extra)
def _right() -> Any:
    return _camera(84.0, -2.0, 17.0, TRUE_FOV_DEG)
def test_the_numbers_of_the_comparison_and_of_the_refusal_are_the_ones_they_were() -> None:
    assert pps.BLIND_VERIFY_V == 6.0 and pps.BLIND_VERIFY_DETECTIONS == 65
    assert pps.BLIND_MIN_SCORE == 7 and pps.BLIND_SWEEP_STANDS_OUT == 1.5 and pps.BLIND_SWEEP_APART_DEG == 5.0
    assert pps.BLIND_CATALOG_STARS == 400 and pps.BLIND_CATALOG_V == 5.5 and pps.BLIND_DETECTIONS == 24
def test_the_comparison_stars_are_every_tile_star_to_v_six_as_unit_vectors() -> None:
    tiles = pps._get_tile_index()
    vectors = pps._blind_verify_vectors(tiles, tiles.epoch_jyear)
    _, ra, _, mag = tiles.query_bright(v_limit=6.0, max_stars=10**8, epoch_jyear=tiles.epoch_jyear)
    assert vectors.shape == (len(ra), 3) and len(ra) > 4000 and float(np.max(mag)) <= 6.0
    assert np.allclose(np.linalg.norm(vectors, axis=1), 1.0)
    assert len(ra) > 10 * pps.BLIND_CATALOG_STARS
def test_the_right_pose_scores_every_detection_it_holds_and_a_far_pose_a_chance_share() -> None:
    dets, tree = _sky(), _tree()
    assert len(dets) > pps.BLIND_VERIFY_DETECTIONS
    assert pps._blind_verify_score(_right(), dets, tree) == pps.BLIND_VERIFY_DETECTIONS
    assert pps._blind_verify_score(_camera(200.0, 45.0, 0.0, TRUE_FOV_DEG), dets, tree) < 0.4 * pps.BLIND_VERIFY_DETECTIONS
    assert pps._blind_verify_score(_right(), [], tree) == 0
def test_a_detection_counts_within_point_four_two_degrees_of_a_star_and_not_at_point_six() -> None:
    from dataclasses import replace
    dets, tree = _sky(), _tree()
    head = pps.BLIND_VERIFY_DETECTIONS
    # The frame is 2000 px across 70 deg: 6 px is about 0.2 deg, 17 px about 0.6 deg
    near = [replace(d, x_px=d.x_px + 6.0) for d in dets]
    far = [replace(d, x_px=d.x_px + 17.0) for d in dets]
    assert pps._blind_verify_score(_right(), near, tree) >= 0.9 * head
    assert pps._blind_verify_score(_right(), far, tree) <= 0.3 * head
def test_a_pose_the_search_count_refuses_is_kept_where_the_pool_stands_it_out(monkeypatch: pytest.MonkeyPatch) -> None:
    # 12 against 9 elsewhere is 1.33 times, under the 1.5: by the search's count the pose is refused, as it was
    dets = _sky()
    given_poses = [(12, _right()), (9, _camera(200.0, 45.0, 0.0, TRUE_FOV_DEG))]
    assert _sweep_poses(monkeypatch, dets, given_poses, verify=False) == []
    kept = _sweep_poses(monkeypatch, dets, given_poses, verify=True)
    assert len(kept) == 1 and kept[0] is given_poses[0][1]
def test_the_comparison_does_not_pick_a_pose_the_pool_does_not_support(monkeypatch: pytest.MonkeyPatch) -> None:
    # The search's count favours the far pose by 12 to 10, under 1.5 times, so it keeps none; the pool favours the right
    # pose, which is the one kept
    dets = _sky()
    far = _camera(200.0, 45.0, 0.0, TRUE_FOV_DEG)
    right = _right()
    kept = _sweep_poses(monkeypatch, dets, [(10, right), (12, far)], verify=True)
    assert len(kept) == 1 and kept[0] is right
    # Two poses the pool does not tell apart (a sky of random points): neither stands out, so none is kept
    noise = _wrong_sky(seed=3, count=90)
    tree = _tree()
    cameras = [_camera(float(ra), float(dec), 0.0, TRUE_FOV_DEG) for ra in range(0, 360, 60) for dec in (-40, 20)]
    scores = [pps._blind_verify_score(c, noise, tree) for c in cameras]
    order = sorted(range(len(cameras)), key=lambda i: scores[i])
    a, b = cameras[order[-1]], cameras[order[-2]]
    assert scores[order[-1]] >= 3 and scores[order[-1]] < 1.5 * scores[order[-2]]
    assert _sweep_poses(monkeypatch, noise, [(9, a), (9, b)], verify=True) == []
def test_a_pose_the_searchs_count_keeps_is_kept_as_it_was_though_the_pool_favours_another(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dets = _sky()
    far = _camera(200.0, 45.0, 0.0, TRUE_FOV_DEG)
    given_poses = [(14, far), (9, _right())]
    assert _sweep_poses(monkeypatch, dets, given_poses, verify=False) == [far]
    assert _sweep_poses(monkeypatch, dets, given_poses, verify=True) == [far]
@settings(max_examples=15, deadline=None)
@given(
    scores=st.lists(st.integers(0, 25), min_size=1, max_size=5),
    axes=st.lists(st.sampled_from([0.0, 3.0, 40.0, 84.0, 120.0, 200.0, 280.0]), min_size=5, max_size=5),
)
def test_property_the_comparison_never_changes_or_drops_a_pose_the_searchs_count_keeps(scores: list[int], axes: list[float]) -> None:
    dets = _sky()
    cameras = [None if score == 0 else _camera(ra, 0.0, 0.0, TRUE_FOV_DEG) for score, ra in zip(scores, axes)]
    given_poses = list(zip(scores, cameras))
    with pytest.MonkeyPatch.context() as patch:
        before = _sweep_poses(patch, dets, list(given_poses), verify=False)
        after = _sweep_poses(patch, dets, list(given_poses), verify=True)
    assert len(before) <= 1 and len(after) <= 1
    if before:
        assert after == before
def test_the_floor_of_the_searchs_count_still_refuses_a_pose_the_pool_supports(monkeypatch: pytest.MonkeyPatch) -> None:
    assert _sweep_poses(monkeypatch, _sky(), [(6, _right())], verify=True) == []
    assert len(_sweep_poses(monkeypatch, _sky(), [(7, _right())], verify=True)) == 1
def test_a_neighbouring_field_of_the_same_place_is_not_elsewhere_by_the_pool_either(monkeypatch: pytest.MonkeyPatch) -> None:
    # The same place at two fields 3 deg apart in axis: both are the pose's own place, so the best stands alone
    dets = _sky()
    near = _camera(87.0, -2.0, 17.0, TRUE_FOV_DEG)
    kept = _sweep_poses(monkeypatch, dets, [(9, near), (10, _right())], verify=True)
    assert len(kept) == 1
def test_the_product_gives_the_sweep_the_comparison_stars(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[Any] = []
    real = pps._blind_sweep_poses
    def spy(*args: Any, **kwargs: Any) -> Any:
        seen.append(kwargs.get("verify_vectors"))
        return real(*args, **kwargs)
    monkeypatch.setattr(pps, "_blind_sweep_poses", spy)
    solution = _solve(_wrong_sky(), TRUE_FOV_DEG)
    tiles = pps._get_tile_index()
    assert solution.status != "calibrated" and len(seen) == 1
    assert seen[0] is not None and seen[0].shape == pps._blind_verify_vectors(tiles, tiles.epoch_jyear).shape
@settings(max_examples=12, deadline=None)
@given(
    ra=st.floats(0.0, 359.0), dec=st.floats(-60.0, 60.0), roll=st.floats(0.0, 359.0), seed=st.integers(0, 10_000),
)
def test_property_the_score_is_bounded_ignores_order_and_the_tail_and_is_full_at_the_true_pose(
    ra: float, dec: float, roll: float, seed: int
) -> None:
    tree = _tree()
    dets = _sky(ra, dec, roll, seed)
    camera = _camera(ra, dec, roll, TRUE_FOV_DEG)
    head = pps.BLIND_VERIFY_DETECTIONS
    score = pps._blind_verify_score(camera, dets, tree)
    assert 0 <= score <= min(head, len(dets))
    assert score == min(head, len(dets))
    rng = np.random.default_rng(seed)
    shuffled = list(dets[:head])
    rng.shuffle(shuffled)
    assert pps._blind_verify_score(camera, shuffled + dets[head:], tree) == score
    assert pps._blind_verify_score(camera, dets[:head], tree) == score
    other = _camera((ra + 90.0) % 360.0, -dec, roll, TRUE_FOV_DEG)
    assert pps._blind_verify_score(other, dets, tree) <= score
