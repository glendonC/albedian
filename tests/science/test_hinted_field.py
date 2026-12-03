"""The hinted horizon search's field (hinted-1, narrow-field-1, tag-rungs-1).
A photo with a time and a place is searched at the field its camera's 35 mm tag gives. Two things broke that search on
real photos (run combined2, rp-b-04 and rp-a-06, both judged by the check; both predicted_only before):
- a narrow field (a zoom of 20 deg): the angle gate of 0.85 deg and a catalog of the 110 brightest stars fit a wide
  frame, so in a narrow one a wrong pose collected as many detections as the right one and the frame held no star of
  the catalog; the refinement's field also could not go under 25 deg
- a tag a few percent off the true field (rp-a-06: 3.2 percent): the pair search finds a pose only within about 1.5
  percent of the true field
The fix searches the tag's field, then its near multiples where the tag's own field gives no pose that passes the gate, shrinks the gate with the field below 60 deg and grows the
catalog with it. The held-out gate and every refusal are unchanged, and no field the search tries is recorded unless the
fit at it passes the gate.
"""
from __future__ import annotations
from dataclasses import replace
import functools
import math
from typing import Any
import numpy as np
from hypothesis import HealthCheck, given, settings, strategies as st
import pytest
from research.benchmarks.phone_photos import render, stars, suite
from services.science import phone_photo_solver as pps
from services.science.wcs_models import SourceDetection

_CATALOG: Any = None


def _catalog() -> Any:
    global _CATALOG
    if _CATALOG is None:
        _CATALOG = stars.TileCatalog()
    return _CATALOG


def _solve(spec: Any, tag_deg: float, utc: str | None = None, fallbacks: bool = True) -> Any:
    frame = render.render_frame(spec, _catalog())
    return pps.solve_phone_photo(
        frame.rgb, obs_utc_iso=utc or spec.utc, observer_lat=spec.lat_deg, observer_lon=spec.lon_deg,
        camera_label=None, fov_diagonal_deg=tag_deg, source_asset_id="src_" + "d" * 16, source_sha256="d" * 63 + "1",
        solution_id="sol_hinted_field", tag_fallbacks=fallbacks,
    )


def _spec(fov_deg: float) -> Any:
    return replace(suite.build_suite("ci")[0], fov_deg=fov_deg)


# --- The numbers, from both sides -------------------------------------------------------------------------------------
def test_the_literals_of_the_narrow_field_search() -> None:
    assert pps.NARROW_FIELD_DEG == 60.0
    assert pps.HORIZON_CATALOG_STARS == 110
    assert pps.HORIZON_CATALOG_MAX == 1000
    assert pps.HORIZON_GATE_DEG == 0.85
    assert pps.REFINE_FOV_MIN_DEG == 5.0
    assert pps.TAG_FIELD_RUNGS == (0.97, 1.03, 0.94, 1.06)


@pytest.mark.parametrize(("fov", "share"), [(145.0, 1.0), (60.0, 1.0), (59.9, 59.9 / 60.0), (30.0, 0.5), (20.0, 1 / 3),
                                             (1.0, 1 / 60.0), (0.1, 1 / 60.0), (0.0, 1 / 60.0)])
def test_the_gate_share_is_one_from_60_deg_up_and_the_fields_ratio_below(fov: float, share: float) -> None:
    assert pps.narrow_field_share(fov) == pytest.approx(share, rel=1e-12)


@pytest.mark.parametrize(("fov", "size"), [(145.0, 110), (60.0, 110), (59.0, 114), (30.0, 440), (20.0, 990),
                                           (19.9, 1000), (5.0, 1000)])
def test_the_catalog_holds_110_stars_from_60_deg_up_and_grows_with_the_square_to_1000(fov: float, size: int) -> None:
    assert pps.horizon_catalog_size(fov) == size


def test_a_wide_field_search_is_exactly_the_old_one() -> None:
    for fov in (60.0, 75.0, 100.0, 145.0):
        assert pps.narrow_field_share(fov) * pps.HORIZON_GATE_DEG == 0.85
        assert pps.horizon_catalog_size(fov) == 110


@settings(max_examples=200, deadline=None)
@given(fov=st.floats(min_value=0.0, max_value=180.0, allow_nan=False))
def test_pbt_the_gate_never_widens_and_a_narrow_frame_holds_as_many_stars_as_at_60_deg(fov: float) -> None:
    share = pps.narrow_field_share(fov)
    assert 0.0 < share <= 1.0
    size = pps.horizon_catalog_size(fov)
    assert 110 <= size <= pps.HORIZON_CATALOG_MAX
    if fov >= 60.0:
        assert share == 1.0 and size == 110
    elif fov >= 19.9:
        # The catalog grows with the square of the field's ratio, so the stars in a frame stay at least as many
        assert size * share * share >= 110 - 1e-9


@settings(max_examples=200, deadline=None)
@given(a=st.floats(min_value=1.0, max_value=180.0, allow_nan=False), b=st.floats(min_value=1.0, max_value=180.0, allow_nan=False))
def test_pbt_a_narrower_field_never_has_a_wider_gate_or_a_smaller_catalog(a: float, b: float) -> None:
    lo, hi = min(a, b), max(a, b)
    assert pps.narrow_field_share(lo) <= pps.narrow_field_share(hi)
    assert pps.horizon_catalog_size(lo) >= pps.horizon_catalog_size(hi)


# --- On rendered frames with a time and a place (fail on main, pass after) ----------------------------------------------
@pytest.mark.parametrize("fov", [20.0, 15.0])
def test_a_narrow_field_with_its_own_tag_is_found(fov: float) -> None:
    solution = _solve(_spec(fov), fov)
    assert solution.status == "calibrated", solution.warnings
    assert solution.wcs is not None and solution.quality is not None
    assert solution.quality.held_out_inliers >= 6 and solution.quality.median_residual_px <= 3.0
    assert solution.wcs.fov_diagonal_deg == pytest.approx(fov, rel=0.02)


@pytest.mark.parametrize("scale", [1.06, 0.9])
def test_a_tag_that_misstates_the_field_by_6_to_10_percent_still_finds_the_pose(scale: float) -> None:
    spec = suite.build_suite("ci")[0]
    solution = _solve(spec, spec.fov_deg * scale)
    assert solution.status == "calibrated", solution.warnings
    assert solution.quality is not None and solution.quality.held_out_inliers >= 6
    assert solution.wcs is not None and solution.wcs.fov_diagonal_deg == pytest.approx(spec.fov_deg, rel=0.03)


# --- Nothing is invented: the tried fields never make a pose the sky does not hold ------------------------------------
# One case per field, each under its own bound (pyproject.toml). At a wrong time no pose passes the gate, so each search
# runs to its end; the 20 deg one, over the narrow field's catalog of 990 to 1000 stars and then its four rungs, takes
# longer alone than the suite's 300 s [measured on main 8679dddd7 in CI's own Linux on this laptop (py312-distro): 686 s,
# and 21 and 19 s for the other two; on the laptop itself at a load of 10 to 19: 177, 10 and 12 s]. Its 1500 s is about
# twice that and keeps the Python job inside its 90 minutes (63 on 8679dddd7's CI run).
@pytest.mark.parametrize("tag_of", [
    pytest.param(lambda fov: fov, id="its-own-field"),
    pytest.param(lambda fov: fov * 1.06, id="six-percent-over"),
    pytest.param(lambda fov: 20.0, id="20-deg", marks=pytest.mark.timeout(1500)),
])
def test_a_wrong_time_gives_no_calibrated_pose_whatever_fields_are_tried(tag_of: Any) -> None:
    spec = suite.build_suite("ci")[0]
    tag = tag_of(spec.fov_deg)
    solution = _solve(spec, tag, utc="2031-02-01T09:30:00+00:00")
    assert solution.status != "calibrated", (tag, solution.warnings)

# --- The rungs are a fallback (tag-rungs-2): a photo whose own field passes the gate keeps its pose ---------------------
def _record_horizon_searches(monkeypatch: pytest.MonkeyPatch) -> list[list[tuple[float, str]]]:
    calls: list[list[tuple[float, str]]] = []
    real = pps._search_horizon_attitude
    def spy(*args: Any, **kwargs: Any) -> Any:
        calls.append([(float(f), m) for f, m in args[7]])
        return real(*args, **kwargs)
    monkeypatch.setattr(pps, "_search_horizon_attitude", spy)
    return calls
def test_the_rung_models_are_the_first_field_times_each_rung_and_nothing_else() -> None:
    out = pps.tag_rung_models([(63.4, "brown-conrady"), (63.4, "kannala-brandt")])
    assert [round(f / 63.4, 10) for f, _ in out] == [0.97, 1.03, 0.94, 1.06]
    assert {m for _, m in out} == {"brown-conrady"}
def test_a_tag_that_passes_the_gate_alone_never_searches_the_rungs(monkeypatch: pytest.MonkeyPatch) -> None:
    spec = suite.build_suite("ci")[0]
    calls = _record_horizon_searches(monkeypatch)
    solution = _solve(spec, spec.fov_deg)
    assert solution.status == "calibrated", solution.warnings
    assert len(calls) == 1
    assert {round(f, 6) for f, _ in calls[0]} == {round(spec.fov_deg, 6)}
def test_a_tag_that_fails_the_gate_alone_goes_on_to_the_rungs_and_a_rung_pose_that_passes_is_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    spec = suite.build_suite("ci")[0]
    tag = spec.fov_deg * 1.06
    calls = _record_horizon_searches(monkeypatch)
    solution = _solve(spec, tag, fallbacks=True)
    assert solution.status == "calibrated", solution.warnings
    assert len(calls) == 2
    assert {round(f / tag, 6) for f, _ in calls[0]} == {1.0}
    assert [round(f / tag, 6) for f, _ in calls[1]] == list(pps.TAG_FIELD_RUNGS)
def test_a_wrong_time_tries_the_rungs_and_still_gives_no_calibrated_pose(monkeypatch: pytest.MonkeyPatch) -> None:
    spec = suite.build_suite("ci")[0]
    calls = _record_horizon_searches(monkeypatch)
    solution = _solve(spec, spec.fov_deg, utc="2031-02-01T09:30:00+00:00", fallbacks=True)
    assert solution.status != "calibrated"
    # The solver retries (a second pass), and each pass searches the tag's field first and the rungs after it
    assert len(calls) >= 2 and len(calls) % 2 == 0
    for own, rungs in zip(calls[0::2], calls[1::2]):
        assert {round(f / spec.fov_deg, 6) for f, _ in own} == {1.0}
        assert [round(f / spec.fov_deg, 6) for f, _ in rungs] == list(pps.TAG_FIELD_RUNGS)
def test_a_solve_without_tag_fallbacks_never_searches_the_rungs_or_the_narrow_gate(monkeypatch: pytest.MonkeyPatch) -> None:
    # rp-a-07 and rp-b-16 on the real corpus: the rung pose the tag's pass took kept 12 and 38 stars where the generic
    # search the job runs next gave 14 and 43. The job asks for the fallbacks only after that search has failed too
    spec = suite.build_suite("ci")[0]
    calls = _record_horizon_searches(monkeypatch)
    _solve(spec, spec.fov_deg * 1.06, fallbacks=False)
    assert len(calls) >= 1 and all({round(f / (spec.fov_deg * 1.06), 6) for f, _ in c} == {1.0} for c in calls)
def test_the_candidate_count_never_falls_when_the_rungs_are_searched_after_the_tags_field() -> None:
    # The job refuses a count that falls within one pass, which failed 24 of 60 real photos in the first run of this change
    spec = suite.build_suite("ci")[0]
    frame = render.render_frame(spec, _catalog())
    seen: list[tuple[int, int]] = []
    solution = pps.solve_phone_photo(
        frame.rgb, obs_utc_iso=spec.utc, observer_lat=spec.lat_deg, observer_lon=spec.lon_deg, camera_label=None,
        fov_diagonal_deg=spec.fov_deg * 1.06, source_asset_id="src_" + "d" * 16, source_sha256="d" * 63 + "1",
        solution_id="sol_hinted_field", on_candidate=lambda done, total: seen.append((done, total)), tag_fallbacks=True,
    )
    assert solution.status == "calibrated", solution.warnings
    assert len(seen) > 2
    assert all(done <= total for done, total in seen)
    assert all(b[0] >= a[0] for a, b in zip(seen, seen[1:])), seen


def test_a_rung_pose_that_fails_the_gate_is_not_kept_in_place_of_the_tags_own_look(monkeypatch: pytest.MonkeyPatch) -> None:
    # The tag's field (1.06 times the true one) gives a pose whose look fails the gate; the rungs then give a pose that
    # passes. Both looks are forced to fail the gate and told apart by their log odds: the tag's 0.0 (status
    # "unresolved"), the rung's 50.0 (status "ambiguous", since its real held-out residuals hold 4 or more inliers)
    spec = suite.build_suite("ci")[0]
    real_look = pps._look_at_pose
    seen: list[Any] = []
    def forced(wcs: Any, **kwargs: Any) -> Any:
        looked = real_look(wcs, **kwargs)
        assert looked.look is not None
        seen.append(looked.look)
        failing = replace(looked.look, passed_gate=False, log_odds=0.0 if len(seen) % 2 == 1 else 50.0)
        return replace(looked, look=failing)
    monkeypatch.setattr(pps, "_look_at_pose", forced)
    solution = _solve(spec, spec.fov_deg * 1.06, fallbacks=True)
    # The solver makes a second pass when the first does not calibrate: each pass looks at the tag's pose, then the rung's
    assert len(seen) >= 2 and len(seen) % 2 == 0
    assert all(len(look.held_out_residuals_all) >= 4 for look in seen[1::2])
    assert solution.status == "unresolved", solution.warnings
    assert not any(f.evidence_class == "catalog_matched" for f in solution.findings)


# --- A caller that sweeps fields keeps the search as it was (tag-rungs-1) ---------------------------------------------
def _solve_swept(spec: Any, tag_deg: float, sweep: list[float], utc: str | None = None) -> Any:
    frame = render.render_frame(spec, _catalog())
    return pps.solve_phone_photo(
        frame.rgb, obs_utc_iso=utc or spec.utc, observer_lat=spec.lat_deg, observer_lon=spec.lon_deg,
        camera_label=None, fov_diagonal_deg=tag_deg, fov_candidates_deg=sweep, source_asset_id="src_" + "d" * 16,
        source_sha256="d" * 63 + "1", solution_id="sol_hinted_field",
    )
@pytest.mark.parametrize("utc", [None, "2031-02-01T09:30:00+00:00"])
def test_a_caller_that_sweeps_fields_searches_those_fields_once_and_never_the_rungs(
    monkeypatch: pytest.MonkeyPatch, utc: str | None
) -> None:
    spec = suite.build_suite("ci")[0]
    sweep = [round(spec.fov_deg * 1.06, 4)]
    calls: list[tuple[list[tuple[float, str]], Any]] = []
    real = pps._search_horizon_attitude
    def spy(*args: Any, **kwargs: Any) -> Any:
        calls.append(([(float(f), m) for f, m in args[7]], (kwargs.get("whole_pool"), kwargs.get("narrow_gate", True))))
        return real(*args, **kwargs)
    monkeypatch.setattr(pps, "_search_horizon_attitude", spy)
    solution = _solve_swept(spec, spec.fov_deg, sweep, utc=utc)
    assert calls, "the horizon search did not run"
    for fovs, whole_pool in calls:
        assert fovs == [(sweep[0], "brown-conrady")]
        assert whole_pool == (False, True)  # not the whole pool, and the narrow gate as sci-hinted made it
    if utc is not None:
        assert solution.status != "calibrated"


# --- The pair window shrinks with the field: a trap the unshrunk gate falls into (narrow-field-1) ----------------------
_TRAP_W, _TRAP_H, _TRAP_FOV = 1600, 1200, 20.0
def _rotation(ax: float, ay: float, az: float) -> Any:
    def turn(angle: float, i: int, j: int) -> Any:
        m = np.eye(3)
        m[i, i] = m[j, j] = math.cos(angle)
        m[i, j], m[j, i] = -math.sin(angle), math.sin(angle)
        return m
    return turn(ax, 1, 2) @ turn(ay, 0, 2) @ turn(az, 0, 1)
def _ray(x_deg: float, y_deg: float) -> Any:
    v = np.array([math.tan(math.radians(x_deg)), math.tan(math.radians(y_deg)), 1.0])
    return v / np.linalg.norm(v)
@functools.lru_cache(maxsize=None)
def _trap(offset_deg: float) -> tuple[list[Any], Any, float]:
    """(detections, camera-frame catalog, focal px) of a 20 deg frame (tangent-plane offsets in degrees):
    - 8 true stars, exactly where their detections are
    - a cluster of 10 detections (one at the centre, 9 on a ring of 0.4 deg) where the sky holds no catalog star
    - a decoy star S and a decoy X whose separation is the separation of the cluster's centre and the first true star
      plus `offset_deg`. A pose that puts the cluster centre on S lies 0.4 deg or less from S for all 10 cluster
      detections, so a gate of 0.85 deg counts 10 (and 11 with a true star) where the right pose holds 8; a gate of
      0.85 * 20 / 60 = 0.283 deg counts 1 for it and 8 for the right pose."""
    half_diag_px = math.hypot(_TRAP_W, _TRAP_H) / 2.0
    focal = half_diag_px / math.tan(math.radians(_TRAP_FOV / 2.0))
    true_xy = [(-6, -4), (-2, -4.5), (3, -4), (7, -3), (-6, 3), (-1, 4), (4, 4.5), (7.5, 2)]
    ring = [(0.4 * math.cos(k), 0.4 * math.sin(k)) for k in np.linspace(0.0, 2.0 * math.pi, 9, endpoint=False)]
    cluster = [(0.0, 0.0), *ring]
    def detection(p: tuple[float, float]) -> SourceDetection:
        return SourceDetection(
            x_px=(_TRAP_W - 1) / 2 + focal * math.tan(math.radians(p[0])),
            y_px=(_TRAP_H - 1) / 2 + focal * math.tan(math.radians(p[1])),
            flux=1000.0, snr=20.0, fwhm_px=3.0, centroid_uncertainty_px=0.3,
        )
    true_rays = [_ray(*p) for p in true_xy]
    pair_deg = math.degrees(math.acos(float(_ray(0.0, 0.0) @ true_rays[0])))
    decoy_s = _ray(-3.0, 8.0)
    east = np.cross(decoy_s, np.array([0.0, 0.0, 1.0]))
    east /= np.linalg.norm(east)
    north = np.cross(decoy_s, east)
    target = math.radians(pair_deg + offset_deg)
    keep_away = [*true_rays, *[_ray(*p) for p in cluster]]
    decoys = []
    for phi in np.linspace(0.0, 2.0 * math.pi, 360, endpoint=False):
        x = math.cos(target) * decoy_s + math.sin(target) * (math.cos(phi) * east + math.sin(phi) * north)
        decoys.append((min(math.degrees(math.acos(min(1.0, float(x @ v)))) for v in keep_away), x))
    decoy_x = max(decoys, key=lambda item: item[0])[1]
    assert max(decoys, key=lambda item: item[0])[0] > 5.0
    return [detection(p) for p in [*true_xy, *cluster]], np.array([*true_rays, decoy_s, decoy_x]), focal
def _search_trap(offset_deg: float, angles: tuple[float, float, float]) -> tuple[Any, Any]:
    from services.science.phone_photo_solver import _ApparentSkyFrame
    detections, cam_cat, _ = _trap(offset_deg)
    rotation = _rotation(*angles)
    frame = _ApparentSkyFrame.from_iso("2024-01-01T00:00:00+00:00", 10.0, 20.0)
    u_cat = np.array([rotation.T @ v for v in cam_cat])
    ra, dec = frame.sky_vec_to_icrs(u_cat)
    found = pps._search_horizon_attitude(
        detections, _TRAP_W, _TRAP_H, frame, u_cat, np.asarray(ra), np.asarray(dec), [(_TRAP_FOV, "brown-conrady")], None,
        takes=lambda rots: np.ones(len(rots), dtype=bool),
    )
    return rotation, found
def _rotation_error_deg(a: Any, b: Any) -> float:
    return math.degrees(math.acos(max(-1.0, min(1.0, (float(np.trace(a @ b.T)) - 1.0) / 2.0))))
@pytest.mark.parametrize("offset_deg", [0.5, 0.6, 0.7])
def test_a_narrow_field_search_takes_the_true_pose_over_a_cluster_that_the_wide_gate_would_collect(offset_deg: float) -> None:
    rotation, found = _search_trap(offset_deg, (0.4, -0.9, 1.3))
    assert found is not None
    assert _rotation_error_deg(np.array(found.cam_rotation), rotation) < 0.05
def _count_with_gate(monkeypatch: pytest.MonkeyPatch, narrow_gate: bool) -> tuple[int, set[float]]:
    """(most detections any pose is credited with, the gates in deg the matches were counted under) for the 20 deg trap."""
    from services.science.phone_photo_solver import _ApparentSkyFrame
    real = pps._horizon_inliers
    counts: list[int] = []
    gates: set[float] = set()
    def spy(d_rays: Any, rotations: Any, u_cat: Any, cos_gate: float) -> Any:
        out = real(d_rays, rotations, u_cat, cos_gate)
        counts.append(int(np.max(out)))
        gates.add(round(math.degrees(math.acos(cos_gate)), 3))
        return out
    detections, cam_cat, _ = _trap(0.6)
    frame = _ApparentSkyFrame.from_iso("2024-01-01T00:00:00+00:00", 10.0, 20.0)
    u_cat = np.array([_rotation(0.4, -0.9, 1.3).T @ v for v in cam_cat])
    ra, dec = frame.sky_vec_to_icrs(u_cat)
    with monkeypatch.context() as scope:
        scope.setattr(pps, "_horizon_inliers", spy)
        pps._search_horizon_attitude(
            detections, _TRAP_W, _TRAP_H, frame, u_cat, np.asarray(ra), np.asarray(dec), [(20.0, "brown-conrady")], None,
            takes=lambda rots: np.ones(len(rots), dtype=bool), narrow_gate=narrow_gate,
        )
    return max(counts), gates
def test_the_wide_search_of_a_field_under_60_deg_counts_matches_within_0_85_deg_and_the_narrow_gate_shrinks_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The decoy pose puts 10 cluster detections within 0.4 deg of one star: counted under 0.85 deg, 1 under 0.283 deg
    wide_count, wide_gates = _count_with_gate(monkeypatch, narrow_gate=False)
    narrow_count, narrow_gates = _count_with_gate(monkeypatch, narrow_gate=True)
    assert wide_gates == {0.85}
    assert narrow_gates == {0.283}
    assert wide_count >= 10
    assert narrow_count == 8

@settings(max_examples=12, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(
    ax=st.floats(min_value=-1.5, max_value=1.5), ay=st.floats(min_value=-1.5, max_value=1.5),
    az=st.floats(min_value=-3.0, max_value=3.0),
)
def test_pbt_the_trap_is_escaped_at_any_attitude(ax: float, ay: float, az: float) -> None:
    rotation, found = _search_trap(0.6, (ax, ay, az))
    assert found is not None
    assert _rotation_error_deg(np.array(found.cam_rotation), rotation) < 0.05

# --- The narrow gate and catalog are a fallback too (sci-loss): a field the wide search calibrates keeps its pose --------
def _record_gates(monkeypatch: pytest.MonkeyPatch) -> list[tuple[list[float], bool]]:
    calls: list[tuple[list[float], bool]] = []
    real = pps._search_horizon_attitude
    def spy(*args: Any, **kwargs: Any) -> Any:
        calls.append(([float(f) for f, _ in args[7]], kwargs.get("narrow_gate", True)))
        return real(*args, **kwargs)
    monkeypatch.setattr(pps, "_search_horizon_attitude", spy)
    return calls
def test_a_field_under_60_deg_that_the_wide_gate_calibrates_is_never_searched_narrow(monkeypatch: pytest.MonkeyPatch) -> None:
    # rp-b-01 (48 deg) kept 43 stars at the wide gate before sci-hinted and 39 at the narrow one
    calls = _record_gates(monkeypatch)
    solution = _solve(_spec(50.0), 50.0)
    assert solution.status == "calibrated", solution.warnings
    assert calls
    assert not any(narrow for _, narrow in calls)
def test_a_narrow_field_is_searched_wide_then_narrow_then_by_rungs_narrow(monkeypatch: pytest.MonkeyPatch) -> None:
    solution_calls = _record_gates(monkeypatch)
    solution = _solve(_spec(20.0), 20.0, fallbacks=True)
    assert solution.status == "calibrated", solution.warnings
    assert [narrow for _, narrow in solution_calls][:1] == [False]
    assert solution_calls[1][1] is True and {round(f, 6) for f in solution_calls[1][0]} == {20.0}
@pytest.mark.parametrize("fov", [20.0, 59.9, 60.0, 84.0])
def test_the_fallback_plan_is_the_narrow_tag_field_under_60_deg_then_the_rungs_always_narrow(fov: float) -> None:
    plan = pps.horizon_fallback_plan([(fov, "brown-conrady"), (fov, "kannala-brandt")])
    assert [narrow for _, narrow in plan] == [True] * len(plan)
    assert plan[-1][0] == pps.tag_rung_models([(fov, "brown-conrady")])
    assert (len(plan) == 2) == (fov < pps.NARROW_FIELD_DEG)
    if fov < pps.NARROW_FIELD_DEG:
        assert plan[0][0] == [(fov, "brown-conrady"), (fov, "kannala-brandt")]
@settings(max_examples=200, deadline=None)
@given(fov=st.floats(min_value=1.0, max_value=145.0, allow_nan=False), alt=st.booleans())
def test_pbt_the_fallback_plan_never_has_a_wide_stage_and_always_ends_in_the_rungs(fov: float, alt: bool) -> None:
    models = [(fov, "brown-conrady")] + ([(fov, "kannala-brandt")] if alt else [])
    plan = pps.horizon_fallback_plan(models)
    assert 1 <= len(plan) <= 2 and all(narrow for _, narrow in plan)
    assert [f for f, _ in plan[-1][0]] == [fov * r for r in pps.TAG_FIELD_RUNGS]
    assert (len(plan) == 2) == (fov < pps.NARROW_FIELD_DEG)

def test_the_wide_search_of_a_narrow_tagged_field_takes_the_110_star_catalog_and_the_narrow_one_the_grown_one(monkeypatch: pytest.MonkeyPatch) -> None:
    sizes: list[int] = []
    real = pps.horizon_catalog_size
    def spy(narrowest: float) -> int:
        sizes.append(real(narrowest))
        return sizes[-1]
    monkeypatch.setattr(pps, "horizon_catalog_size", spy)
    solution = _solve(_spec(20.0), 20.0, fallbacks=True)
    assert solution.status == "calibrated", solution.warnings
    assert sizes[:1] == [pps.HORIZON_CATALOG_STARS]
    assert sizes[1] == pps.horizon_catalog_size(20.0) > pps.HORIZON_CATALOG_STARS
