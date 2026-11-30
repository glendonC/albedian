"""The solver's warnings a person reads, in the design lane's plain words (C16, .lead/uiux/UIUX-solvewords-READY.md,
decided by the lead 2026-11-19 12:45; FIELD walk-0900 item 5): the no-match result shows the solve's warnings
verbatim, so a refused gate and a first match too small to check each say what happened, with no engine words.

Covers both solvers' refused-gate warning and the phone solver's too-few-stars warning: the sentences as decided, the
old engine words gone from both modules, and the plate solver writing its sentence on a refused gate. Since
solver-words-plain-one (UIUX-enginewords-READY.md, ruled by the lead 2026-11-30 05:21): section 1's two sentences for
a search that kept no match and a frame with too few points of light, and section 5's words on a matched star's card
that these two files write (the fit and refined stars' notes, the brightness caution, the distance sentence's frame).
"""

from __future__ import annotations

import hashlib
from pathlib import Path

from services.science import phone_photo_solver, solver

GATE_REFUSED = "A possible match was found, but the stars held back to check it did not land where it put them, so it was not kept."
TOO_FEW = "The first possible match held too few stars to be checked."
NO_MATCH = "No possible match held up."
TOO_FEW_POINTS = "Too few points of light to match to stars."
FIT_STAR = (
    "This star was one of those the match was fitted to, so it lines up because it was used. Its name rests on three "
    "things: the check of the whole match, no other catalog star at least a tenth as bright lying near it, and its "
    "catalog brightness agreeing with the light measured."
)
REFINED_STAR = (
    "This star was used to fine-tune the match after the check, so it lines up partly because of that. The check "
    "still stands: it measured this star first, against a match made without it."
)
ROOT = Path(__file__).resolve().parents[2]


def test_both_solvers_say_a_refused_gate_in_the_decided_words() -> None:
    assert phone_photo_solver.GATE_REFUSED_WARNING == GATE_REFUSED
    assert solver.GATE_REFUSED_WARNING == GATE_REFUSED


def test_the_phone_solver_says_a_first_match_too_small_to_check_in_the_decided_words() -> None:
    assert phone_photo_solver.TOO_FEW_STARS_WARNING == TOO_FEW


def test_both_solvers_say_no_match_and_too_few_points_in_plain_words_with_no_count() -> None:
    # solve-walk: the four sentences C16 missed reached the no-match screen as engine words, one with a count of
    # measured points, which star-count-web-one took off every screen
    for module in (phone_photo_solver, solver):
        assert module.NO_MATCH_WARNING == NO_MATCH
        assert module.TOO_FEW_POINTS_WARNING == TOO_FEW_POINTS
        assert not any(ch.isdigit() for ch in module.TOO_FEW_POINTS_WARNING)


def test_the_plate_solver_writes_the_plain_words_on_a_frame_with_too_few_points_and_on_no_match() -> None:
    from services.science.wcs_models import SourceDetection

    few = [SourceDetection(x_px=100.0 + 40 * k, y_px=80.0 + 30 * k, flux=5000.0, snr=25.0, fwhm_px=2.5,
                           centroid_uncertainty_px=0.1) for k in range(4)]
    named = {"source_asset_id": "src-synthetic", "source_sha256": hashlib.sha256(b"solver warning words").hexdigest()}
    assert solver.solve_and_verify_field(few, 960, 540, **named).warnings == [TOO_FEW_POINTS]
    # Eight detections within 18 px of each other form no triangle the matcher can use
    clustered = [SourceDetection(x_px=500.0 + 1.5 * k, y_px=300.0 + 2.0 * k, flux=5000.0, snr=25.0, fwhm_px=2.5,
                                 centroid_uncertainty_px=0.1) for k in range(8)]
    assert solver.solve_and_verify_field(clustered, 960, 540, **named).warnings == [NO_MATCH]


def test_a_matched_stars_card_says_its_notes_in_the_ruled_words() -> None:
    assert phone_photo_solver.NAMING_FIT_STAR_NOTE == FIT_STAR
    assert phone_photo_solver.NAMING_REFINE_STAR_NOTE == REFINED_STAR
    assert solver.NAMING_FIT_STAR_NOTE == FIT_STAR
    assert phone_photo_solver.magnitude_band_words("Gaia G") == (
        "Its brightness is the catalog's own Gaia G measure, not the usual V magnitude."
    )
    for module in ("services/science/phone_photo_solver.py", "services/science/solver.py"):
        text = (ROOT / module).read_text(encoding="utf-8")
        assert 'f"Distance is {st.distance_source}; not measured from this photo."' in text, module


def test_a_stars_distance_says_where_it_comes_from_in_the_ruled_words() -> None:
    from services.science.catalog import get_star_by_name

    rigel = get_star_by_name("Rigel")
    assert rigel.distance_source == "from the star's Hipparcos 2007 parallax, with the range its error allows"
    text = (ROOT / "services/science/catalog_model.py").read_text(encoding="utf-8")
    for words in ("Bailer-Jones et al.'s (2021) estimate from the star's Gaia DR3 parallax, colour and brightness, with "
                  '"\n                "its likely range',
                  "Bailer-Jones et al.'s (2021) estimate from the star's Gaia DR3 parallax, with its likely range"):
        assert words in text
    for old in ('"1000/parallax from Hipparcos 2007, with the interval from the parallax error"',
                "estimate from Gaia DR3, with its 16th to 84th percentiles\""):
        assert old not in text, old


def test_no_engine_words_are_left_in_the_warnings_a_person_reads() -> None:
    for module in ("services/science/phone_photo_solver.py", "services/science/solver.py"):
        text = (ROOT / module).read_text(encoding="utf-8")
        for old in ("did not pass coincidence-weighed held-out and dual-path verification gate",
                    "did not pass independent held-out calibration gate",
                    "Initial WCS hypothesis matched too few stars for refinement",
                    "pattern matching found no consistent WCS solution",
                    "Insufficient point sources",
                    "not measured from this image",
                    "agrees with the solution by construction",
                    "magnitude, not the usual V."):
            assert old not in text, (module, old)
