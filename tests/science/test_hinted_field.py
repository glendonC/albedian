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
import math
from typing import Any
from hypothesis import HealthCheck, given, settings, strategies as st
import pytest
from research.benchmarks.phone_photos import render, stars, suite
from services.science import phone_photo_solver as pps

_CATALOG: Any = None


def _catalog() -> Any:
    global _CATALOG
    if _CATALOG is None:
        _CATALOG = stars.TileCatalog()
    return _CATALOG


def _solve(spec: Any, tag_deg: float, utc: str | None = None) -> Any:
    frame = render.render_frame(spec, _catalog())
    return pps.solve_phone_photo(
        frame.rgb, obs_utc_iso=utc or spec.utc, observer_lat=spec.lat_deg, observer_lon=spec.lon_deg,
        camera_label=None, fov_diagonal_deg=tag_deg, source_asset_id="src_" + "d" * 16, source_sha256="d" * 63 + "1",
        solution_id="sol_hinted_field",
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
def test_a_wrong_time_gives_no_calibrated_pose_whatever_fields_are_tried() -> None:
    spec = suite.build_suite("ci")[0]
    for tag in (spec.fov_deg, spec.fov_deg * 1.06, 20.0):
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
def test_a_tag_that_fails_the_gate_alone_goes_on_to_the_rungs_and_is_kept_only_if_the_fit_passes(monkeypatch: pytest.MonkeyPatch) -> None:
    spec = suite.build_suite("ci")[0]
    tag = spec.fov_deg * 1.06
    calls = _record_horizon_searches(monkeypatch)
    solution = _solve(spec, tag)
    assert solution.status == "calibrated", solution.warnings
    assert len(calls) == 2
    assert {round(f / tag, 6) for f, _ in calls[0]} == {1.0}
    assert [round(f / tag, 6) for f, _ in calls[1]] == list(pps.TAG_FIELD_RUNGS)
def test_a_wrong_time_tries_the_rungs_and_still_gives_no_calibrated_pose(monkeypatch: pytest.MonkeyPatch) -> None:
    spec = suite.build_suite("ci")[0]
    calls = _record_horizon_searches(monkeypatch)
    solution = _solve(spec, spec.fov_deg, utc="2031-02-01T09:30:00+00:00")
    assert solution.status != "calibrated"
    # The solver retries (a second pass), and each pass searches the tag's field first and the rungs after it
    assert len(calls) >= 2 and len(calls) % 2 == 0
    for own, rungs in zip(calls[0::2], calls[1::2]):
        assert {round(f / spec.fov_deg, 6) for f, _ in own} == {1.0}
        assert [round(f / spec.fov_deg, 6) for f, _ in rungs] == list(pps.TAG_FIELD_RUNGS)
def test_the_candidate_count_never_falls_when_the_rungs_are_searched_after_the_tags_field() -> None:
    # The job refuses a count that falls within one pass, which failed 24 of 60 real photos in the first run of this change
    spec = suite.build_suite("ci")[0]
    frame = render.render_frame(spec, _catalog())
    seen: list[tuple[int, int]] = []
    solution = pps.solve_phone_photo(
        frame.rgb, obs_utc_iso=spec.utc, observer_lat=spec.lat_deg, observer_lon=spec.lon_deg, camera_label=None,
        fov_diagonal_deg=spec.fov_deg * 1.06, source_asset_id="src_" + "d" * 16, source_sha256="d" * 63 + "1",
        solution_id="sol_hinted_field", on_candidate=lambda done, total: seen.append((done, total)),
    )
    assert solution.status == "calibrated", solution.warnings
    assert len(seen) > 2
    assert all(done <= total for done, total in seen)
    assert all(b[0] >= a[0] for a, b in zip(seen, seen[1:])), seen
