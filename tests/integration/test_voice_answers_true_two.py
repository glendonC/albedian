"""answers-true-two (LEAD ANSWER 12:56 on 1 Dec, SCIENCE-INGEST's freeze check): what the answer route says about the
Moon, the Sun and the planets the predicted sky places, from the app's own ephemeris for the file's capture time and
place, where it said the photo's data held no value or no finding had the name.

- How far is the Moon? A body the solve placed (its finding holds no distance, only its subtitle's rounded figure) is
  answered by the ephemeris's own distance for the capture time and place, with its error bounds, predicted.
- Where is the Sun? A body the predicted sky would place but did not (it was below the horizon), on a file with its
  capture time and place, is answered by the ephemeris's own altitude and azimuth there, as the screen's own sentence
  places it; and How far by its distance. Mercury and Neptune keep the sentence that the app does not predict them, and
  a question of any other kind about such a body keeps its refusal.
- What is that? with nothing selected and nothing named says the app's decided sentence (the contract's
  nothing_in_view), as the app's own parser does.
"""

from __future__ import annotations

from dataclasses import replace
import json
import math
import re
from pathlib import Path
from typing import Any

import pytest

from services.contracts import voice as contract
from services.science.ephemeris import compute_solar_system_ephemerides
from services.science.predicted_sky import sky_phase
from services.voice import answers

ROOT = Path(__file__).resolve().parents[2]
SOLUTIONS = json.loads((ROOT / "tests" / "fixtures" / "python_contract_solutions.json").read_text(encoding="utf-8"))
METHODS = {"Moon": "moon", "Sun": "sun"}


def ephemeris_of(solution: dict[str, Any], body: str) -> Any:
    place = solution["observerLocation"]
    return compute_solar_system_ephemerides(solution["observedAtUTC"], place["latDeg"], place["lonDeg"], (body,))[0]


def statement(answer: dict[str, Any], quantity: str) -> dict[str, Any]:
    return next(s for s in answer["statements"] if s["quantity"] == quantity)


def with_body(base: str, holder: str, body: str) -> dict[str, Any]:
    """`base`'s solution with `holder`'s finding of `body` added: a body the solve placed, at `base`'s time and place."""
    solution = SOLUTIONS[base]
    held = next(f for f in SOLUTIONS[holder]["findings"] if f["id"] == f"finding-predicted-{body.lower()}")
    return {**solution, "findings": [*solution["findings"], {**held, "observationSolutionId": solution["id"]}]}


@pytest.mark.parametrize(("question", "body"), [("how far is the moon?", "Moon"), ("How far away is Saturn?", "Saturn")])
def test_a_body_the_solve_placed_is_answered_its_distance_from_the_ephemeris(question: str, body: str) -> None:
    solution = SOLUTIONS["horizon_predicted_only"]
    answer = answers.answer_question(question, solution, None)
    contract.VOICE_ANSWER.validate_python(answer)
    assert answer["status"] == "answered", answer
    said = statement(answer, "distance")
    expected = ephemeris_of(solution, body)
    finding = next(f for f in solution["findings"] if f["title"] == body)
    assert said["subject"] == {"kind": "finding", "findingId": finding["id"], "evidenceClass": "predicted"}
    assert said["evidenceClass"] == "predicted"
    assert said["source"] == {"kind": "ephemeris", "method": METHODS.get(body, "planet")}
    assert said["value"]["unit"] == "au"
    assert said["value"]["amount"] == pytest.approx(expected.distance_au, rel=1e-12)
    bounds = said["value"]["uncertainty"]
    assert bounds["kind"] == "interval" and bounds["meaning"] == "error_bound"
    assert bounds["lower"] == pytest.approx(expected.distance_lower_au, rel=1e-12)
    assert bounds["upper"] == pytest.approx(expected.distance_upper_au, rel=1e-12)
    assert said["value"]["amount"] != 0.002  # never the subtitle's rounded figure


@pytest.mark.parametrize("body", ["Moon", "Sun"])
def test_a_body_the_predicted_sky_did_not_place_is_answered_where_the_ephemeris_puts_it(body: str) -> None:
    solution = SOLUTIONS["plate_calibrated"]
    assert not any(f.get("title") == body for f in solution["findings"])
    answer = answers.answer_question(f"where is the {body.lower()}?", solution, None)
    contract.VOICE_ANSWER.validate_python(answer)
    assert answer["status"] == "answered", answer
    expected = ephemeris_of(solution, body)
    # Only the height its sentence speaks of (UIUX: no azimuth, which the screen never says)
    assert [s["quantity"] for s in answer["statements"]] == ["altitude"]
    for quantity, amount in (("altitude", expected.alt_deg),):
        said = statement(answer, quantity)
        assert said["subject"] == {"kind": "ephemeris_body", "body": body}
        assert said["evidenceClass"] == "predicted"
        assert said["source"] == {"kind": "ephemeris", "method": METHODS[body]}
        assert said["value"] == {"kind": "number", "amount": pytest.approx(amount, abs=1e-9), "unit": "deg"}
    assert answer["sentence"].startswith("Predicted, not measured: "), answer


def test_a_body_the_predicted_sky_did_not_place_is_answered_its_distance() -> None:
    solution = SOLUTIONS["plate_calibrated"]
    answer = answers.answer_question("how far is the sun?", solution, None)
    contract.VOICE_ANSWER.validate_python(answer)
    said = statement(answer, "distance")
    assert said["subject"] == {"kind": "ephemeris_body", "body": "Sun"}
    assert said["source"] == {"kind": "ephemeris", "method": "sun"}
    assert said["value"]["amount"] == pytest.approx(ephemeris_of(solution, "Sun").distance_au, rel=1e-12)


@pytest.mark.parametrize("question", ["how bright is the moon?", "what colour is the sun?", "what constellation is mars in?"])
def test_another_kind_about_a_body_the_predicted_sky_did_not_place_keeps_its_refusal(question: str) -> None:
    answer = answers.answer_question(question, SOLUTIONS["plate_calibrated"], None)
    assert (answer["status"], answer["reason"]) == ("unanswerable", "not_found_in_this_sky"), answer


# AUDIT's verdict answers-true-two (LEAD ANSWER 15:00 on 1 Dec): a question that asks a body's azimuth, right ascension,
# declination or coordinates by name is answered as asked, as main answered it, by a body the solve placed, and keeps
# main's refusal for one it did not place; the horizon sentence answers where and how high alone
FIGURE_QUESTIONS = (
    ("azimuth", "what is the moon's azimuth", ("azimuth",)),
    ("right ascension", "what is the moon's right ascension", ("right_ascension",)),
    ("declination", "what is the moon's declination", ("declination",)),
    ("coordinates", "what are the moon's coordinates", ("right_ascension", "declination")),
    ("where and azimuth", "where is the moon, and its azimuth?", ("altitude", "azimuth")),
    ("typed in capitals", "What is the Moon's Azimuth?", ("azimuth",)),
)
HEIGHT_QUESTIONS = ("where is the moon?", "how high is the moon", "what's the moon's altitude", "where in the sky is the moon")


@pytest.mark.parametrize(("phrase", "question", "asked"), FIGURE_QUESTIONS, ids=[row[0] for row in FIGURE_QUESTIONS])
def test_a_placed_body_asked_a_figure_by_name_is_answered_as_main_answered_it(phrase: str, question: str, asked: tuple[str, ...]) -> None:
    answer = answers.answer_question(question, SOLUTIONS["horizon_predicted_only"], None)
    contract.VOICE_ANSWER.validate_python(answer)
    assert answer["status"] == "answered", answer
    assert [s["quantity"] for s in answer["statements"]] == ["altitude", "azimuth", "right_ascension", "declination"]
    for quantity in asked:
        assert statement(answer, quantity)["subject"]["findingId"] == "finding-predicted-moon"
    assert answer["sentence"] == "Predicted, not measured: the Moon was 32.2 degrees up, at azimuth 224.3 degrees."


@pytest.mark.parametrize(("phrase", "question", "asked"), FIGURE_QUESTIONS, ids=[row[0] for row in FIGURE_QUESTIONS])
def test_a_body_the_solve_did_not_place_asked_a_figure_by_name_keeps_mains_refusal(phrase: str, question: str, asked: tuple[str, ...]) -> None:
    answer = answers.answer_question(question, SOLUTIONS["plate_calibrated"], None)
    assert (answer["status"], answer["reason"], answer["sentence"]) == (
        "unanswerable", "not_found_in_this_sky", "No finding in this photo is named Moon."), answer
    assert answers.asks_coordinates(question)


@pytest.mark.parametrize("sample", ["horizon_predicted_only", "plate_calibrated"])
@pytest.mark.parametrize("question", HEIGHT_QUESTIONS)
def test_where_and_how_high_take_the_horizon_sentence_placed_or_not(question: str, sample: str) -> None:
    answer = answers.answer_question(question, SOLUTIONS[sample], None)
    contract.VOICE_ANSWER.validate_python(answer)
    assert [s["quantity"] for s in answer["statements"]] == ["altitude"], answer
    assert re.fullmatch(r"Predicted, not measured: the Moon was about \d+ degrees (above|below) the horizon\.", answer["sentence"])
    assert not answers.asks_coordinates(question)


def test_mercury_keeps_the_sentence_that_the_app_does_not_predict_it_on_a_file_with_a_place() -> None:
    answer = answers.answer_question("where is Mercury?", SOLUTIONS["plate_calibrated"], None)
    assert (answer["reason"], answer["sentence"]) == (
        "not_found_in_this_sky", "The app does not predict where Mercury is, so it cannot be found in this photo's sky.")


def test_a_file_with_no_time_keeps_its_refusal() -> None:
    answer = answers.answer_question("where is the moon?", SOLUTIONS["plate_calibrated_timeless"], None)
    assert answer["status"] == "unanswerable", answer


def test_what_is_that_with_nothing_selected_or_named_says_the_decided_sentence() -> None:
    solution = SOLUTIONS["plate_calibrated"]
    for question in ("What is that?", "what star is that?", "which star is this?", "how far is it?", "how bright is that?"):
        answer = answers.answer_question(question, solution, None)
        contract.VOICE_ANSWER.validate_python(answer)
        assert answer["status"] == "unanswerable", answer
        assert answer["sentence"] == contract.refusal_sentence({"kind": "nothing_in_view"}), answer


def test_what_is_that_with_a_star_selected_is_still_answered() -> None:
    solution = SOLUTIONS["plate_calibrated"]
    star = next(f for f in solution["findings"] if f.get("evidenceClass") == "catalog_matched")
    answer = answers.answer_question("What is that?", solution, star["id"])
    assert answer["status"] == "answered", answer


# The sentences, in UIUX's words (UIUX-answers-true-two-READY.md, ruling ONE of the lead's 12:56 order)
NOT_IN_FILE = "Nothing in this {noun}'s data answers that."


@pytest.mark.parametrize("noun", answers.NOUNS)
@pytest.mark.parametrize("question", ["When was this photo taken?", "what time was this taken", "When was it shot?"])
def test_when_was_this_taken_says_the_files_own_time_as_the_screen_writes_it(question: str, noun: str) -> None:
    answer = answers.answer_question(question, SOLUTIONS["plate_calibrated"], None, noun=noun)
    contract.VOICE_ANSWER.validate_python(answer)
    assert answer["sentence"] == f"This {noun}'s file says it was taken at 2030-01-01 02:00 UTC.", answer


def test_the_time_is_the_minute_the_moment_falls_in() -> None:
    assert answers.sky_time_words("2025-09-16T15:43:59.999Z") == "2025-09-16 15:43 UTC"
    assert answers.sky_time_words("2030-01-01T00:00:00Z") == "2030-01-01 00:00 UTC"


def test_a_camera_time_with_no_zone_says_the_moment_is_not_known() -> None:
    solution = {k: v for k, v in SOLUTIONS["plate_calibrated"].items() if k != "observedAtUTC"}
    solution["warnings"] = [*solution["warnings"], answers.NO_ZONE]
    answer = answers.answer_question("When was this photo taken?", solution, None)
    assert answer["sentence"] == "The file gives the camera's time but no time zone, so the moment is not known."


@pytest.mark.parametrize("noun", answers.NOUNS)
def test_a_file_with_no_time_says_so(noun: str) -> None:
    answer = answers.answer_question("When was this photo taken?", SOLUTIONS["plate_calibrated_timeless"], None, noun=noun)
    assert answer["sentence"] == f"This {noun} has no recorded capture time."


@pytest.mark.parametrize("noun", answers.NOUNS)
def test_where_was_this_taken_says_the_files_own_place_as_the_screen_writes_it(noun: str) -> None:
    answer = answers.answer_question("Where was this taken?", SOLUTIONS["plate_calibrated"], None, noun=noun)
    contract.VOICE_ANSWER.validate_python(answer)
    assert answer["sentence"] == f"This {noun}'s file gives its place as 30.00° N · 40.00° W.", answer


def test_the_place_rounds_as_the_screens_to_fixed() -> None:
    # toFixed(2) rounds the double's exact value, a tie to the larger: 12.125 is exact (a tie, up); 1.005 lies below it
    assert answers.sky_place_words(12.125, -1.005) == "12.13° N · 1.00° W"
    assert answers.sky_place_words(-33.8688, 151.2093) == "33.87° S · 151.21° E"


def test_a_file_with_no_place_keeps_the_sentence_that_is_then_true() -> None:
    answer = answers.answer_question("Where was this taken?", SOLUTIONS["plate_calibrated_timeless"], None)
    assert answer["sentence"] == NOT_IN_FILE.format(noun="photo")


@pytest.mark.parametrize("noun", answers.NOUNS)
@pytest.mark.parametrize(("question", "lent", "said"), [
    ("When was this photo taken?", "timeFrom", "The phone app's record says this {noun} was taken at 2030-01-01 02:00 UTC."),
    ("Where was this taken?", "placeFrom", "The phone app's record gives this {noun}'s place as 30.00° N · 40.00° W."),
])
def test_a_time_or_place_the_phone_apps_record_lent_says_so(question: str, lent: str, said: str, noun: str) -> None:
    # UIUX-answers-true-two-READY.md item 8: not the file's, so never "the file says"
    solution = {**SOLUTIONS["plate_calibrated"], "pointingHint": {"timeFrom": "file", "placeFrom": "file", lent: "record"}}
    answer = answers.answer_question(question, solution, None, noun=noun)
    contract.VOICE_ANSWER.validate_python(answer)
    assert answer["sentence"] == said.format(noun=noun), answer


def test_where_is_the_moon_is_not_read_as_where_the_photo_was_taken() -> None:
    answer = answers.answer_question("where is the moon?", SOLUTIONS["horizon_predicted_only"], None)
    assert answer["question"] == "sky_position"


@pytest.mark.parametrize("body", ["Moon", "Sun"])
def test_a_body_below_the_horizon_is_placed_in_the_screens_words(body: str) -> None:
    solution = SOLUTIONS["plate_calibrated"]
    altitude = ephemeris_of(solution, body).alt_deg
    assert altitude < -0.5
    answer = answers.answer_question(f"Where is the {body}?", solution, None)
    whole = int(abs(altitude) + 0.5)
    assert answer["sentence"] == f"Predicted, not measured: the {body} was about {whole} degrees below the horizon.", answer
    assert [s["quantity"] for s in answer["statements"]] == ["altitude"]


def test_a_body_the_solve_placed_is_placed_in_the_screens_words() -> None:
    solution = SOLUTIONS["horizon_predicted_only"]
    moon = next(f for f in solution["findings"] if f["title"] == "Moon")
    answer = answers.answer_question("where is the moon?", solution, None)
    whole = int(abs(moon["skyPosition"]["altDeg"]) + 0.5)
    word = "above" if moon["skyPosition"]["altDeg"] > 0 else "below"
    assert answer["sentence"] == f"Predicted, not measured: the Moon was about {whole} degrees {word} the horizon.", answer
    assert [s["quantity"] for s in answer["statements"]] == ["altitude"]


@pytest.mark.parametrize(("altitude", "said"), [
    (-43.14, "The Moon was about 43 degrees below the horizon."), (10.27, "The Moon was about 10 degrees above the horizon."),
    (1.2, "The Moon was about 1 degree above the horizon."), (-0.6, "The Moon was about 1 degree below the horizon."),
    (0.49, "The Moon was on the horizon."), (-0.49, "The Moon was on the horizon."),
])
def test_the_horizon_sentence_rounds_as_the_screens_sun_line(altitude: float, said: str) -> None:
    assert answers.horizon_sentence("The Moon", altitude) == said


# AUDIT-C's edge (LEAD ANSWER 15:31 on 1 Dec): the screen says the Sun was on the horizon from sunset's 50 arcminutes
# below up to half a degree above; the answer says so too, at every altitude the screen's sentence is made for
_SCREEN_WORDS = re.compile(r"about (\d+ degrees?) (above|below) the horizon")


# Every hundredth of a degree from 3 below to 3 above, and each edge of the band with its nearest floats either side
_SUNSET = -50.0 / 60.0
SUN_ALTITUDES = [h / 100 for h in range(-300, 301)] + [
    edge for at in (_SUNSET, 0.5) for edge in (at, math.nextafter(at, -1.0), math.nextafter(at, 1.0))
]


@pytest.mark.parametrize("altitude", SUN_ALTITUDES)
def test_the_suns_horizon_sentence_says_what_the_screens_sun_line_says(altitude: float) -> None:
    screen = sky_phase(altitude).sentence
    said = answers.horizon_sentence("The Sun", altitude, sun=True)
    if "on the horizon" in screen:
        assert said == "The Sun was on the horizon.", (altitude, screen)
    else:
        words = _SCREEN_WORDS.search(screen)
        assert words is not None, screen
        assert said == f"The Sun was about {words[1]} {words[2]} the horizon.", (altitude, screen)


@pytest.mark.parametrize(("body", "said"), [
    ("Sun", "Predicted, not measured: the Sun was on the horizon."),
    ("Moon", "Predicted, not measured: the Moon was about 1 degree below the horizon."),
])
def test_a_body_just_under_the_horizon_is_said_as_the_screen_says_it(body: str, said: str, monkeypatch: pytest.MonkeyPatch) -> None:
    solution = SOLUTIONS["plate_calibrated"]
    real = answers.compute_solar_system_ephemerides

    def just_under(*args: Any, **kwargs: Any) -> Any:
        return [replace(found, alt_deg=-0.6) for found in real(*args, **kwargs)]

    monkeypatch.setattr(answers, "compute_solar_system_ephemerides", just_under)
    answer = answers.answer_question(f"where is the {body.lower()}?", solution, None)
    contract.VOICE_ANSWER.validate_python(answer)
    assert answer["sentence"] == said, answer


@pytest.mark.parametrize(("km", "said"), [
    (368_072, "368,000 kilometres"), (151_827_079, "152 million kilometres"), (1_279_059_023, "1.28 billion kilometres"),
    (384_660, "385,000 kilometres"), (999_400, "999,000 kilometres"), (999_600, "1 million kilometres"),
])
def test_a_solar_system_distance_reads_in_three_figures_with_million_and_billion(km: float, said: str) -> None:
    assert answers.kilometres(km) == said


def test_the_moons_distance_is_said_in_kilometres() -> None:
    solution = SOLUTIONS["horizon_predicted_only"]
    answer = answers.answer_question("How far is the Moon?", solution, None)
    km = ephemeris_of(solution, "Moon").distance_au * answers.AU_KM
    assert answer["sentence"] == f"Predicted, not measured: the Moon was about {answers.kilometres(km)} away.", answer


def deep_sky(title: str, code: str, constellation: str) -> dict[str, Any]:
    solution = SOLUTIONS["plate_calibrated"]
    finding = {"id": f"finding-openngc-{code}", "observationSolutionId": solution["id"], "evidenceClass": "predicted",
               "title": title, "catalogRef": {"id": f"openngc-{code}", "provider": "OpenNGC", "releaseVersion": "OpenNGC",
                                              "catalogSourceId": code, "commonName": title, "constellation": constellation,
                                              "objectType": "deep_sky"}}
    return {**solution, "findings": [*solution["findings"], finding]}


@pytest.mark.parametrize(("title", "code", "identity", "constellation"), [
    ("Eagle Nebula", "NGC6611", "that is the Eagle Nebula.", "the Eagle Nebula is in Serpens."),
    ("Butterfly Cluster", "NGC6405", "that is the Butterfly Cluster.", "the Butterfly Cluster is in Scorpius."),
    ("Ptolemy's Cluster", "NGC6475", "that is Ptolemy's Cluster.", "Ptolemy's Cluster is in Scorpius."),
    ("Omega Centauri", "NGC5139", "that is Omega Centauri.", "Omega Centauri is in Centaurus."),
])
def test_a_deep_sky_name_takes_its_article(title: str, code: str, identity: str, constellation: str) -> None:
    where = {"Serpens": "Ser", "Scorpius": "Sco", "Centaurus": "Cen"}[constellation.split(" is in ")[1].rstrip(".")]
    solution = deep_sky(title, code, where)
    selected = f"finding-openngc-{code}"
    said = answers.answer_question("What is that?", solution, selected)["sentence"]
    assert said == f"Predicted, not measured: {identity}", said
    said = answers.answer_question("What constellation is it in?", solution, selected)["sentence"]
    assert said == f"Predicted, not measured: {constellation}", said


def test_a_designation_title_takes_no_article() -> None:
    assert answers.deep_sky_article("NGC 6611") == ""
    assert answers.deep_sky_article("Eagle Nebula") == "the "


# The 45 common names of the bake that take no "the" (UIUX-answers-true-two-READY.md item 4: pinned, so a name added to
# the bake lands in one list or the other by a person's choice)
NO_ARTICLE = [
    "Al Sufi's Cluster", "Alnilam", "Amas de l'Ecu de Sobieski", "Barnard's Galaxy", "Barnard's Merope Nebula",
    "Bode's Galaxy", "Brocchi's Cluster", "Browning", "Caroline's Cluster", "Centaurus A", "Coddington's Nebula",
    "Copeland's Blue Snowball", "Fornax A", "Fornax B", "Fornax Dwarf Cluster 3", "Fourcade-Figueroa", "Gem A",
    "Herschel's Jewel Box", "Hind's Nebula", "Hind's Variable Nebula", "Hubble's Nebula", "Jupiter's Ghost Nebula",
    "Leo I", "Mairan's Nebula", "Nubecula Major", "Omega Centauri", "Orion B", "Perseus A", "Polarissima Australis",
    "Polarissima Borealis", "Ptolemy's Cluster", "Rosette A", "Rosette B", "Schmidt's Nova Cygni", "Sextans A",
    "Sextans B", "Seyfert's Sextet", "Stephan's Quintet", "Wolf-Lundmark-Melotte", "gam Cyg", "h & chi Persei",
    "the Guitar", "the Running Man Nebula", "the War and Peace Nebula", "the Witch Head Nebula",
]


def test_the_bakes_common_names_take_the_article_by_the_pinned_lists() -> None:
    table = json.loads((ROOT / "apps" / "web" / "public" / "catalog" / "deepsky" / "openngc.json").read_text(encoding="utf-8"))
    at = table["columns"].index("commonNames")
    common = sorted({n for row in table["rows"] for n in (row[at] or []) if isinstance(n, str)})
    assert len(common) == 175
    assert [n for n in common if not answers.deep_sky_article(n)] == NO_ARTICLE
    assert sum(1 for n in common if answers.deep_sky_article(n)) == 130


def test_a_selection_this_sky_does_not_hold_keeps_its_sentence() -> None:
    # Something was selected, so "nothing is selected" would be untrue: the selection is not in this solution
    answer = answers.answer_question("What is that?", SOLUTIONS["plate_calibrated"], "finding-star-not-here")
    assert answer["sentence"] == "This photo's data holds no value for that.", answer


def test_the_app_parsers_body_place_phrases_are_the_routes() -> None:
    # The app sends a question these phrases ask about a body this sky did not place to the route (answers-true-two,
    # the parser half: packages/observation/src/voiceParser.ts BODY_PLACE_PHRASES)
    source = (ROOT / "packages" / "observation" / "src" / "voiceParser.ts").read_text(encoding="utf-8")
    start = source.index("export const BODY_PLACE_PHRASES")
    listed = re.findall(r"'([^']+)'|\"([^\"]+)\"", source[source.index("[", start) : source.index("];", start)])
    phrases = dict(answers.QUESTION_PHRASES)
    assert set(answers.COORDINATE_PHRASES) <= set(phrases["sky_position"])
    height = tuple(phrase for phrase in phrases["sky_position"] if phrase not in answers.COORDINATE_PHRASES)
    assert tuple(single or double for single, double in listed) == height + phrases["distance"]


def test_the_app_parsers_held_place_phrases_are_the_routes() -> None:
    # The app sends a question these phrases ask about one thing this sky holds to the route (answers-true-three, LEAD
    # ANSWER 17:41 on 1 Dec, scope ruled 18:12: packages/observation/src/voiceParser.ts HELD_PLACE_PHRASES): the body
    # place phrases and the route's COORDINATE_PHRASES, each a phrase the route reads
    source = (ROOT / "packages" / "observation" / "src" / "voiceParser.ts").read_text(encoding="utf-8")
    start = source.index("export const HELD_PLACE_PHRASES")
    listed = re.findall(r"'([^']+)'|\"([^\"]+)\"", source[source.index("[", start) : source.index("];", start)])
    assert "...BODY_PLACE_PHRASES" in source[start : source.index("];", start)]
    phrases = dict(answers.QUESTION_PHRASES)
    assert tuple(single or double for single, double in listed) == answers.COORDINATE_PHRASES
    assert set(answers.COORDINATE_PHRASES) <= set(phrases["sky_position"])


def test_the_app_parsers_height_phrases_are_the_routes_altitude_and_azimuth() -> None:
    # The words for which the app asks that a held thing hold its height and azimuth before the route is asked
    # (answers-true-three: packages/observation/src/voiceParser.ts HEIGHT_PHRASES): each a route phrase for where a
    # thing was, and none of right ascension, declination or coordinates, which the route says of any finding
    source = (ROOT / "packages" / "observation" / "src" / "voiceParser.ts").read_text(encoding="utf-8")
    start = source.index("export const HEIGHT_PHRASES")
    listed = re.findall(r"'([^']+)'|\"([^\"]+)\"", source[source.index("[", start) : source.index("];", start)])
    height = tuple(single or double for single, double in listed)
    assert height == ("how high", "altitude", "azimuth")
    assert set(height) <= set(dict(answers.QUESTION_PHRASES)["sky_position"])


# answers-coordinates-named-one (LEAD ANSWER 13:38 on 2 Dec, FIELD's walk of main e1d40c796): the app now sends the right
# ascension or declination of any one thing the sky holds to the route, whose card names those two lines. The route's
# answer on main, pinned: a held star with its height is answered with its sentence and the figure asked among its
# statements, from the star's own stored place; a thing that holds no place says this photo's data holds no value
STAR_COORDINATE_QUESTIONS = (
    ("declination", "What is the declination of Rigel?", "declination", "decDeg"),
    ("right ascension", "what is rigel's right ascension", "right_ascension", "raDeg"),
    ("typed in capitals", "WHAT IS THE DECLINATION OF RIGEL?", "declination", "decDeg"),
)


@pytest.mark.parametrize(("kind", "question", "quantity", "field"), STAR_COORDINATE_QUESTIONS, ids=[row[0] for row in STAR_COORDINATE_QUESTIONS])
def test_a_held_stars_right_ascension_or_declination_is_in_its_card(kind: str, question: str, quantity: str, field: str) -> None:
    solution = SOLUTIONS["plate_calibrated"]
    answer = answers.answer_question(question, solution, None)
    contract.VOICE_ANSWER.validate_python(answer)
    assert answer["status"] == "answered", answer
    assert [s["quantity"] for s in answer["statements"]] == ["altitude", "azimuth", "right_ascension", "declination"]
    rigel = next(f for f in solution["findings"] if f["id"] == "finding-star-rigel")
    said = statement(answer, quantity)
    assert said["value"]["amount"] == rigel["skyPosition"][field]
    assert said["evidenceClass"] == "catalog_matched"
    assert said["subject"]["findingId"] == "finding-star-rigel"
    assert answer["sentence"] == "Rigel was 50.2 degrees up, at azimuth 198.4 degrees."


@pytest.mark.parametrize("question", ["what is the declination of rigel", "what is the right ascension of rigel"])
def test_a_held_thing_with_no_place_keeps_a_plain_refusal(question: str) -> None:
    solution = SOLUTIONS["plate_calibrated"]
    placeless = {**solution, "findings": [{**f, "skyPosition": None} if f["id"] == "finding-star-rigel" else f
                                          for f in solution["findings"]]}
    answer = answers.answer_question(question, placeless, None)
    assert (answer["status"], answer["reason"], answer["sentence"]) == (
        "unanswerable", "not_in_the_data", "This photo's data holds no value for that."), answer
