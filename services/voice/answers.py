"""Answer a person's question about a stored photo from its stored solution: the reader behind
POST /api/voice/answer/{sha256}.

What was asked is read from the words by fixed tables (QUESTION_PHRASES, REFUSING_WORDS, and the closed class of
English negators NEGATORS, whole words of the request folded and lowered by the tracked Unicode 15.1 tables); what is
answered comes only from the stored ObservationSolution's own fields, at the paths the answer contract lists
(services/contracts/voice.py SOLUTION_FIELD_SOURCES), or from the deterministic lunar phase service
(services/science/radiometry.py) for the solution's capture time. Each statement's evidence class is the one its source
decides (CLASS_RULES), and a sentence that speaks of a predicted or simulated value says so in its own words. No model
reads the question here. The route answers only a question that asks for exactly one kind about exactly one thing;
anything else, and anything the photo's data does not answer, is the contract's refusal with its reason and one fixed
sentence. Nothing here logs.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import ROUND_HALF_EVEN, ROUND_HALF_UP, Decimal, localcontext
from functools import lru_cache
import math
import re
from typing import Any

from pydantic import ValidationError

from services.contracts import voice as contract
from services.contracts.designation import flamsteed_long_designation
from services.contracts.designation_tables import (
    DESIGNATION_CONSTELLATIONS,
    DESIGNATION_INDICES,
    DESIGNATION_LETTERS,
)
from services.contracts.voice import lower_case
from services.science import deep_sky_catalog, radiometry
from services.science.ephemeris import AU_KM, compute_solar_system_ephemerides
from services.science.pose_estimate import SUNRISE_SUNSET_ALT_DEG
from services.science.predicted_sky import NO_ZONE, NO_ZONE_OR_PLACE
from services.voice import intent, names
from services.voice.grammar import VOICE_GRAMMAR, fold

# What a question asks, by the words that ask it. Every kind with a phrase in the request is asked; identity's
# phrases ("what is that") also stand in front of another kind's ("what is that star's distance"), so identity counts
# only when no other kind is asked
QUESTION_PHRASES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("moon_phase", ("phase of the moon", "moon phase", "moon's phase", "what phase", "full moon", "new moon",
                    "half moon", "how much of the moon", "moon lit")),
    ("confidence", ("how sure", "how confident", "confidence", "how accurate", "how reliable", "can i trust",
                    "how certain")),
    ("photo_contents", ("what is in this photo", "what's in this photo", "what is in the photo", "what's in the photo",
                        "in this picture", "how many stars", "what can you see", "what do you see")),
    ("distance", ("how far", "distance", "light years", "parsecs", "how distant")),
    ("colour_temperature", ("what colour", "what color", "colour", "color", "temperature", "how hot", "spectral")),
    ("brightness", ("how bright", "brightness", "magnitude", "how faint", "how dim")),
    ("constellation", ("constellation",)),
    ("sky_position", ("where is", "how high", "altitude", "azimuth", "coordinates", "right ascension", "declination",
                      "where in the sky")),
    ("identity", ("what is that", "what's that", "which star", "what star", "what is it", "what's it", "what is this",
                  "what's this", "identify", "name of", "what object")),
)
_WIDE_KIND = "identity"
# The sky position phrases that ask a figure the horizon sentence does not say (UIUX-answers-true-two-READY.md item 2
# rules that sentence for "where" and "how high" alone): a body the solve placed, asked one of these, is answered as
# main answered it, and a body it did not place keeps main's refusal (AUDIT's verdict answers-true-two, LEAD ANSWER
# 15:00 on 1 Dec). Each is one of sky_position's phrases, and none is in the app parser's BODY_PLACE_PHRASES
COORDINATE_PHRASES: tuple[str, ...] = ("azimuth", "coordinates", "right ascension", "declination")
_COORDINATES = re.compile(
    r"\b(?:" + "|".join(re.escape(p) for p in sorted(COORDINATE_PHRASES, key=len, reverse=True)) + r")\b", re.ASCII
)
# "What is" (or "what's") in a question naming a thing asks what that thing is ("what is Omega Centauri", "so what's
# the Jewel Box"): identity, the wide kind, read only when no other kind is asked and the words name something, so
# "what is the weather" asks nothing and "what is the distance of Acrux" asks the distance
_WHAT_IS_NAMED = re.compile(r"\bwhat(?:\s+is|'s)\s+\S", re.ASCII)
# The closed class of English negators (not, every n't form with and without its apostrophe, cannot, no, never, none,
# nothing, neither, nor, without, except, anything but, other than, instead of); right before a comma a negator is an
# interjection ("no, how far is it?") and does not negate the clause
NEGATORS: tuple[str, ...] = (
    "not", "don't", "doesn't", "didn't", "won't", "wouldn't", "can't", "couldn't", "shouldn't", "isn't", "aren't",
    "wasn't", "weren't", "haven't", "hasn't", "hadn't", "mustn't", "needn't", "dont", "doesnt", "didnt", "wont",
    "wouldnt", "cant", "couldnt", "shouldnt", "isnt", "arent", "wasnt", "werent", "havent", "hasnt", "hadnt",
    "mustnt", "neednt", "cannot", "no", "never", "none", "nothing", "neither", "nor", "without", "except",
    "anything but", "other than", "instead of",
)
_NEGATOR_PATTERN = re.compile(
    r"\b(?:" + "|".join(re.escape(w) for w in sorted(NEGATORS, key=len, reverse=True)) + r")\b(?!,)", re.ASCII
)
# Words that make a question another question than any kind answers (the lead's ruling, answers-4b v2): a sentence
# that holds one is refused. A superlative is a word of at least five letters ending in -est but for NOT_SUPERLATIVE,
# or one of the words listed. Its limit: an irregular superlative or a comparison the lists do not hold ("the pick of
# them") is not seen.
REFUSING_WORDS: dict[str, tuple[str, ...]] = {
    "superlative": ("most", "least", "worst", "best"),
    "comparison": ("than", "more", "less", "compare", "compared", "comparing", "comparison", "versus", "vs"),
    "relation": ("between", "apart", "among", "each other", "relative to"),
}
# Words of five or more letters ending in -est that rank nothing, each one a question about one thing may say
NOT_SUPERLATIVE = ("northwest", "southwest", "interest", "honest", "request", "suggest", "guest", "quest", "forest",
                   "harvest", "modest", "manifest")
_SUPERLATIVE = re.compile(r"\b[a-z]+est\b", re.ASCII)
_REFUSING = re.compile(
    r"\b(?:" + "|".join(re.escape(w) for words in REFUSING_WORDS.values() for w in sorted(words, key=len, reverse=True))
    + r")\b", re.ASCII)
# A clause: the words between two of these marks. A negator takes away the kinds asked in its own clause
_CLAUSE_MARK = re.compile(r"[,;.!?]")
# The quantities stated for a question about one finding, in this order, each from its path in the stored solution
FINDING_PATHS: dict[str, tuple[tuple[str, ...], ...]] = {
    # The title, the one its card shows, never the common-name field, which holds the catalog id where the IAU names
    # file has none (voice-star-name-2); a predicted body's title is its name
    "identity": (("title",), ("catalogRef", "objectType")),
    "distance": (("catalogRef", "bailerJonesDistancePc", "median"), ("inferredDistancePc", "median")),
    "brightness": (("catalogRef", "apparentMagnitude"), ("sourceDetection", "snr")),
    "colour_temperature": (("catalogRef", "colorIndexBpRp"), ("catalogRef", "spectralType")),
    "constellation": (("catalogRef", "constellation"),),
    "sky_position": (("skyPosition", "altDeg"), ("skyPosition", "azDeg"), ("skyPosition", "raDeg"), ("skyPosition", "decDeg")),
}
# For the photo as a whole
SOLUTION_PATHS: dict[str, tuple[tuple[str, ...], ...]] = {
    "photo_contents": (("quality", "detectedCandidateCount"), ("quality", "matchedInlierCount")),
    "confidence": (("status",), ("quality", "matchedInlierCount"), ("quality", "heldOutPairCount"),
                   ("quality", "medianResidualArcsec"), ("quality", "medianResidualPx"), ("poseEstimate", "maxCenterOffsetDeg")),
}
# A sky not worked out places nothing on it
UNSOLVED = frozenset({"pending", "unresolved", "ambiguous"})
# The plate solver's own floor: under 6 detections it tries no match (services/science/solver.py, `if len(detections)
# < 6`), as the web's no-match line reads it (apps/web/src/services/skyLayerWords.ts SOLVER_MIN_DETECTIONS)
SOLVER_MIN_DETECTIONS = 6
# The no-match line in its approved form, with no number (UIUX-starcount-READY.md F2, the web's skyLayerWords.ts)
NO_MATCH = "The points of light could not be matched to stars."
NO_MATCH_TOO_FEW = "Too few points of light to match to stars."
# A distance is given once: the catalog's own, else the one the solution inferred
_ONE_OF = {"distance"}
PARSEC_LIGHT_YEARS = 3.261563777  # IAU: one parsec in light years, for the sentence only
# [proposed] The words in front of a sentence that speaks of a value of this class, so what a person reads or hears
# says it was not measured in the photo. Observed and catalog-matched values need none.
CLASS_WORDS = {"predicted": "Predicted, not measured: ", "simulated": "Drawn by the app, not measured: "}
# [proposed] With no stored bounds a number keeps two significant figures
FIGURES_WITHOUT_BOUNDS = 2
# Decimal digits that hold the exact difference of any two doubles' shortest reprs (17 significant digits each, their
# exponents from -324 to 308), so a half width's leading digit is read with no rounding
EXACT_DIGITS = 700
# [proposed] The sentences of the refusals the words themselves cause
SENTENCE_RANKS = "That compares or ranks things; I answer one value of one thing."
SENTENCE_TWO_KINDS = "That asks more than one thing; ask one at a time."
SENTENCE_TWO_NAMES = "That names more than one thing; ask about one at a time."
SENTENCE_ONLY_NEGATED = "I heard what not to answer, and no question left to answer."
# [proposed] An answered value whose number is too long for one spoken sentence
SENTENCE_TOO_LONG = "That value is too long to say in one sentence."
# The recording's own noun in every sentence that names it: "clip" for a video, "photo" for a still (C34, ruled 21 Nov
# 14:40 in .lead/uiux/UIUX-voiceyet2-READY.md; "clip" is the decided noun of C14, C16, C25 and D33)
NOUNS = ("photo", "clip")
# Every 3-letter IAU code and OpenNGC's two Serpens halves ("Se1" Serpens Caput, "Se2" Serpens Cauda) mapped to the
# constellation's full Latin name for spoken sentences; a stored full Latin name stays as it is
CONSTELLATION_NAMES: dict[str, str] = {
    **{abbr: latin for abbr, latin, _genitive in DESIGNATION_CONSTELLATIONS},
    "Se1": "Serpens",
    "Se2": "Serpens",
}


def constellation_name(stored: str) -> str:
    """The full Latin constellation name for a stored 3-letter IAU code, OpenNGC's 'Se1'/'Se2' ('Serpens'), or a stored
    full Latin name."""
    return CONSTELLATION_NAMES.get(stored, stored)


def noun_of(media_kind: str | None) -> str:
    """The noun a sentence names a recording of this SourceAsset media kind by: "clip" for a video, else "photo"."""
    return "clip" if media_kind == "video" else "photo"


def _lowered(question: str) -> str:
    return lower_case(fold(VOICE_GRAMMAR, question).strip(intent._JAVASCRIPT_TRIM))


def asked_kinds(question: str) -> tuple[set[str], bool]:
    """The kinds the words ask, less every kind a negator takes away in its own clause, and whether one was taken."""
    text = _lowered(question)
    negators = [match.start() for match in _NEGATOR_PATTERN.finditer(text)]
    asked: set[str] = set()
    negated = False
    start = 0
    for end in [mark.start() for mark in _CLAUSE_MARK.finditer(text)] + [len(text)]:
        here = {kind for kind, pattern in _PATTERNS if pattern.search(text, start, end)}
        if here and any(start <= at < end for at in negators):
            negated = True
        else:
            asked |= here
        start = end + 1
    if len(asked) > 1:
        asked.discard(_WIDE_KIND)
    return asked, negated


def asks_coordinates(question: str) -> bool:
    """Whether the words ask a sky position's azimuth, right ascension, declination or coordinates by name."""
    return _COORDINATES.search(_lowered(question)) is not None


def ranks_or_relates(question: str) -> bool:
    """Whether the words compare, rank or relate things (REFUSING_WORDS, or a superlative ending in -est)."""
    text = _lowered(question)
    if _REFUSING.search(text):
        return True
    return any(word not in NOT_SUPERLATIVE and len(word) > 4 for word in _SUPERLATIVE.findall(text))


def question_kind(question: str) -> str:
    """The one kind the words ask, or the contract's unanswerable kind when they ask none, or more than one."""
    asked, _negated = asked_kinds(question)
    return next(iter(asked)) if len(asked) == 1 else contract.UNANSWERABLE_QUESTION_KIND


def refusal_sentence(reason: str, question: str | None = None, name: str | None = None, noun: str = "photo") -> str:
    """The one sentence of a refusal, for its reason (the name no finding has, when there is one), naming the
    recording by its noun. The sky not worked out says no "yet": it is said while a solve runs and after one ended
    without a sky (C34)."""
    if reason == "not_found_in_this_sky" and name in UNPREDICTED_BODIES:
        # Only what the app knows, as the app parser's refusal says it (the contract's not_predicted sentence)
        media = "video" if noun == "clip" else "photo"
        return contract.refusal_sentence({"kind": "not_predicted", "said": lower_case(name), "name": name}, media)
    if reason == "not_found_in_this_sky":
        nameless = f"No finding in this {noun} has that name."
        said = f"No finding in this {noun} is named {name}." if name else nameless
        return said if contract.utf16_length(said) <= contract.ANSWER_SENTENCE_MAX_UTF16 else nameless
    return {
        "photo_not_solved": f"This {noun}'s sky has not been worked out, so nothing in it can be answered.",
        "no_time_or_place": f"That needs the {noun}'s capture time, which this {noun} does not have.",
        "not_in_the_data": f"This {noun}'s data holds no value for that.",
        "outside_the_data": f"Nothing in this {noun}'s data answers that.",
    }[reason]


# The predicted sky's reasons (the contract's NO_PREDICTION_WARNINGS) that say the file has no capture time
_NO_TIME_KINDS = frozenset({"no_time_to_predict", "no_time_or_place_to_predict"})


def _says_no_time(solution: dict[str, Any]) -> bool:
    """True when the stored solve says the file has no capture time, with or without a place (NO_TIME, NO_TIME_OR_PLACE)."""
    return any(isinstance(warning, str) and contract.NO_PREDICTION_WARNINGS.get(warning) in _NO_TIME_KINDS
               for warning in solution.get("warnings") or [])


# The predicted sky's reasons that say the file gives the camera's time with no time zone, with a place or with none
# (zone-with-place-one)
_ZONELESS_WARNINGS = frozenset({NO_ZONE, NO_ZONE_OR_PLACE})
# The Moon's phase asked of such a file on a worked out sky: the reveal's own words for what the file lacks, and that
# the phase wants it, where the no-time sentence would say the file has no capture time, which is untrue of a file that
# gives the camera's (answers-true-plain-one, LEAD ANSWER 03:13 on 1 Dec)
SENTENCE_PHASE_NO_ZONE = "The file gives the camera's time but no time zone, which the Moon's phase needs."


def _says_zoneless(solution: dict[str, Any]) -> bool:
    """True when the stored solve says the file gives the camera's time but no time zone (NO_ZONE, NO_ZONE_OR_PLACE)."""
    return any(isinstance(warning, str) and warning in _ZONELESS_WARNINGS for warning in solution.get("warnings") or [])


def no_prediction_sentence(name: str, solution: dict[str, Any], noun: str = "photo") -> str | None:
    """The sentence for a body the predicted sky would place, named `name` as the answer's targets name it ("Moon",
    "Mars"), when the stored solve says the file gives no place, no capture time or neither to predict it from (C38
    and C38n: the predicted sky's own warning, the contract's NO_PREDICTION_WARNINGS); None when either is not so. It
    is the app parser's refusal of a command about the same body (packages/observation/src/voiceParser.ts). A camera
    time with no zone and a place (NO_ZONE) maps to no C38 kind (UIUX-enginewords-READY.md section 10, RULED 13:38 on
    30 Nov): None, so the question takes the route's own words, a sky not worked out where it was not, and on a sky
    that was, the body not found in it, as the parser says not_in_this_sky."""
    if name not in PREDICTED_BODY_LABELS:
        return None
    warnings = solution.get("warnings")
    kind = next((contract.NO_PREDICTION_WARNINGS[warning] for warning in warnings or []
                 if isinstance(warning, str) and warning in contract.NO_PREDICTION_WARNINGS), None)
    if kind is None or kind == "sky_not_worked_out":
        return None
    # The Moon and the Sun take their article in a sentence, as the app's refusals name them; a planet takes none
    shown = f"the {name}" if name in ("Moon", "Sun") else name
    media = "video" if noun == "clip" else "photo"
    return contract.refusal_sentence({"kind": kind, "said": lower_case(name), "name": shown}, media)


def _refused(question: str, reason: str, solution: dict[str, Any] | None, name: str | None = None,
             sentence: str | None = None, noun: str = "photo") -> dict[str, Any]:
    answer: dict[str, Any] = {"status": "unanswerable", "question": question, "reason": reason,
                              "sentence": sentence or refusal_sentence(reason, question, name, noun)}
    if solution is not None and isinstance(solution.get("id"), str):
        answer["observationSolutionId"] = solution["id"]
    return answer


def _get(node: Any, path: tuple[Any, ...]) -> Any:
    for step in path:
        if not isinstance(node, dict) or step not in node:
            return None
        node = node[step]
    return node


def _row(path: tuple[str, ...], finding: bool) -> dict[str, Any] | None:
    pattern = ["findings", "*", *path] if finding else list(path)
    return next((row for row in contract.SOLUTION_FIELD_SOURCES if row["path"] == pattern), None)


def _statement(subject: dict[str, Any], row: dict[str, Any], value: Any, path: list[Any]) -> dict[str, Any] | None:
    """A statement of the stored value, with the class its source decides; None when the source states nothing
    about this subject or the value is not one the contract takes."""
    key = subject["evidenceClass"] if subject["kind"] == "finding" else subject["kind"]
    decided = contract.CLASS_RULES[row["rule"]].get(key)
    if decided is None or value is None or isinstance(value, bool):
        return None
    if row["unit"] is None:
        if not isinstance(value, str):
            return None
        stated = {"kind": "text", "text": value}
    else:
        if not isinstance(value, (int, float)):
            return None
        stated = {"kind": "number", "amount": value, "unit": row["unit"]}
    statement = {"subject": subject, "quantity": row["quantity"], "value": stated, "evidenceClass": decided,
                 "source": {"kind": "solution_field", "path": path}}
    try:
        contract.ANSWER_STATEMENT.validate_python(statement)
    except ValidationError:
        return None
    return statement


def moon_statements(moment: str) -> list[dict[str, Any]]:
    """The Moon's phase for a capture time, from the lunar phase service: computed, so predicted."""
    phase = radiometry.compute_lunar_phase_and_illumination(moment)
    moon = {"kind": "ephemeris_body", "body": "Moon"}
    return [{"subject": moon, "quantity": quantity, "value": value, "evidenceClass": "predicted",
             "source": {"kind": "ephemeris", "method": "lunar_phase"}}
            for quantity, value in (
                ("illuminated_fraction", {"kind": "number", "amount": phase["illuminationFraction"], "unit": "fraction"}),
                ("phase_angle", {"kind": "number", "amount": phase["alphaDeg"], "unit": "deg"}),
                ("moon_phase_name", {"kind": "text", "text": phase["phaseName"]}))]


# The ephemeris method the answer contract names for each body it computes (EPHEMERIS_METHODS), the phase's aside
_BODY_METHODS: dict[str, str] = {body: method for method, spec in contract.EPHEMERIS_METHODS.items()
                                  if method != "lunar_phase" for body in spec["bodies"]}
# What the ephemeris answers of a body, by the question's kind: where it was, and how far (answers-true-two)
_EPHEMERIS_QUANTITIES: dict[str, tuple[str, ...]] = {"sky_position": ("altitude", "azimuth"), "distance": ("distance",)}


def ephemeris_statements(body: str, kind: str, solution: dict[str, Any], subject: dict[str, Any]) -> list[dict[str, Any]]:
    """Where the app's own ephemeris puts `body` at the file's capture time and place, or how far it was, for a question
    of `kind` (answers-true-two, LEAD ANSWER 12:56 on 1 Dec): the same method and inputs the solve's predicted sky ran,
    so a body it placed is answered its distance (its finding holds only the subtitle's rounded figure) and a body it
    did not place, being below the horizon, is answered where it was. Computed, so predicted by the contract's own rule
    (CLASS_RULES "ephemeris"). None without a capture time in UTC and a place, outside the ephemeris's years, or for a
    kind the ephemeris does not answer."""
    quantities = _EPHEMERIS_QUANTITIES.get(kind)
    method = _BODY_METHODS.get(body)
    moment = solution.get("observedAtUTC")
    place = solution.get("observerLocation")
    if quantities is None or method is None or not isinstance(moment, str) or not isinstance(place, dict) or \
            not _numbers(place.get("latDeg"), place.get("lonDeg")):
        return []
    try:
        found = compute_solar_system_ephemerides(moment, place["latDeg"], place["lonDeg"], (body,))[0]
    except (ValueError, KeyError):
        return []
    values = {
        "altitude": {"kind": "number", "amount": found.alt_deg, "unit": "deg"},
        "azimuth": {"kind": "number", "amount": found.az_deg, "unit": "deg"},
        "distance": {"kind": "number", "amount": found.distance_au, "unit": "au",
                     "uncertainty": {"kind": "interval", "lower": found.distance_lower_au,
                                     "upper": found.distance_upper_au, "meaning": "error_bound"}},
    }
    key = subject["evidenceClass"] if subject["kind"] == "finding" else subject["kind"]
    decided = contract.CLASS_RULES["ephemeris"].get(key)
    if decided is None:
        return []
    statements = []
    for quantity in quantities:
        said = {"subject": subject, "quantity": quantity, "value": values[quantity], "evidenceClass": decided,
                "source": {"kind": "ephemeris", "method": method}}
        try:
            contract.ANSWER_STATEMENT.validate_python(said)
        except ValidationError:
            return []
        statements.append(said)
    return statements


def _degrees(value: int) -> str:
    return f"{value} degree" if value == 1 else f"{value} degrees"


def horizon_sentence(name: str, altitude_deg: float, *, sun: bool = False) -> str:
    """Where a body of the Solar System was, in the screen's own words and rounding (the predicted sky's Sun line,
    predicted_sky.sky_phase: whole degrees with "about"; no azimuth, which the screen never says): "The Sun was about 43
    degrees below the horizon." (answers-true-two, UIUX-answers-true-two-READY.md item 2). Rounded to none, on it; the
    Sun on it through the screen's own band, from sunset's 50 arcminutes below up to half a degree above, where the
    screen says "on the horizon" (AUDIT-C's edge, LEAD ANSWER 15:31 on 1 Dec)."""
    whole = math.floor(abs(altitude_deg) + 0.5)
    if whole == 0 or (sun and SUNRISE_SUNSET_ALT_DEG < altitude_deg < 0.5):
        return f"{name} was on the horizon."
    return f"{name} was about {_degrees(whole)} {'above' if altitude_deg > 0 else 'below'} the horizon."


# The article before a deep-sky common name (UIUX-answers-true-two-READY.md item 4): "the" before every one but a
# person's possessive, a name that already begins with "the", a bare designation, and these proper names
DEEP_SKY_PROPER_NAMES = frozenset({
    "Alnilam", "Omega Centauri", "Centaurus A", "Fornax A", "Fornax B", "Fornax Dwarf Cluster 3", "Perseus A",
    "Orion B", "Rosette A", "Rosette B", "Gem A", "Leo I", "Sextans A", "Sextans B", "Nubecula Major",
    "Polarissima Australis", "Polarissima Borealis", "Wolf-Lundmark-Melotte", "Fourcade-Figueroa", "Browning",
})
# A possessive in form that is no person's
_DEEP_SKY_THE_ANYWAY = frozenset({"Cat's Eye Nebula"})
_DEEP_SKY_DESIGNATION = re.compile(
    r"^(?:\d|(?:alf|bet|gam|del|eps|zet|eta|tet|iot|kap|lam|mu|nu|xi|omi|pi|rho|sig|tau|ups|phi|chi|psi|ome)\b|Mel |"
    r"SDSS |h & chi)", re.IGNORECASE)
_DEEP_SKY_NOUN_END = re.compile(r"(?:Nebula|Cluster|Cloud|Galaxy)$", re.IGNORECASE)


@lru_cache(maxsize=1)
def deep_sky_common_names() -> frozenset[str]:
    """Every common name of the baked deep-sky table, and each row's display name where it is one of them or its
    written-in-full form: the names a deep-sky finding's title can be (never an NGC or IC designation)."""
    table, at = deep_sky_catalog.table_and_columns()
    found: set[str] = set()
    for row in table["rows"]:
        common = [n for n in row[at["commonNames"]] or [] if isinstance(n, str)]
        found.update(common)
        if common:
            found.add(deep_sky_catalog.display_name(row[at["name"]], common))
    return frozenset(found)


def deep_sky_article(name: str) -> str:
    """"the " before a deep-sky common name by UIUX's rule, else ""; "" for anything not one (a designation title)."""
    if name not in deep_sky_common_names():
        return ""
    if name in _DEEP_SKY_THE_ANYWAY:
        return "the "
    if "'" in name or lower_case(name).startswith("the ") or name in DEEP_SKY_PROPER_NAMES:
        return ""
    if _DEEP_SKY_DESIGNATION.match(name) and not _DEEP_SKY_NOUN_END.search(name):
        return ""
    return "the "


# When and where the recording was made, asked of the file (answers-true-two): a word that asks when or where, and a word
# for its making, so "when was this photo taken?" and "where was this shot?" and not "where is the Moon?"
_WHEN_MADE = re.compile(r"\b(?:when|what time|what date|which day|what day)\b.*\b(?:taken|shot|captured|recorded|filmed)\b",
                        re.ASCII)
_WHERE_MADE = re.compile(r"\bwhere\b.*\b(?:taken|shot|captured|recorded|filmed)\b", re.ASCII)


def sky_time_words(moment: str) -> str:
    """The moment as the predicted sky screen writes it (apps/web/src/reveal/predictedSky.ts formatSkyTime): the minute
    it falls in, "2025-09-16 15:43 UTC"."""
    at = datetime.fromisoformat(moment.replace("Z", "+00:00")).astimezone(timezone.utc)
    return f"{at:%Y-%m-%d %H:%M} UTC"


def sky_place_words(lat_deg: float, lon_deg: float) -> str:
    """The place as the predicted sky screen writes it (predictedSky.ts formatSkyPlace, toFixed(2), a tie away from
    zero): "32.53° N · 95.63° W"."""
    def two(value: float) -> str:
        return str(Decimal(abs(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    return f"{two(lat_deg)}° {'N' if lat_deg >= 0 else 'S'} · {two(lon_deg)}° {'E' if lon_deg >= 0 else 'W'}"


def file_fact_sentence(question: str, solution: dict[str, Any] | None, noun: str = "photo") -> str | None:
    """The sentence for "When was this photo taken?" and "Where was this taken?" in UIUX's words
    (UIUX-answers-true-two-READY.md item 1), from the file's own time and place as the predicted sky screen writes them;
    a time or a place the phone app's pointing record lent, not the file (the solution's pointing hint says so), is said
    as the record's (item 8). None for any other question, with no stored solution, and for the place where neither
    gives one (the refusal is then true)."""
    if solution is None:
        return None
    lowered = _lowered(question)
    lent = solution.get("pointingHint") if isinstance(solution.get("pointingHint"), dict) else {}
    if _WHEN_MADE.search(lowered):
        moment = solution.get("observedAtUTC")
        if isinstance(moment, str):
            try:
                said = sky_time_words(moment)
            except ValueError:
                return None
            if lent.get("timeFrom") == "record":
                return f"The phone app's record says this {noun} was taken at {said}."
            return f"This {noun}'s file says it was taken at {said}."
        if _says_zoneless(solution):
            return "The file gives the camera's time but no time zone, so the moment is not known."
        return f"This {noun} has no recorded capture time."
    if _WHERE_MADE.search(lowered):
        place = solution.get("observerLocation")
        if not isinstance(place, dict) or not _numbers(place.get("latDeg"), place.get("lonDeg")):
            return None
        said = sky_place_words(place["latDeg"], place["lonDeg"])
        if lent.get("placeFrom") == "record":
            return f"The phone app's record gives this {noun}'s place as {said}."
        return f"This {noun}'s file gives its place as {said}."
    return None


def _is_deep_sky(finding: dict[str, Any] | None) -> bool:
    return finding is not None and _get(finding, ("catalogRef", "objectType")) == "deep_sky"


def _body_of(finding: dict[str, Any]) -> str | None:
    """The body a finding is, when the ephemeris computed it (its id is the predicted sky's or the observed Moon's,
    and its title, up to its bracket, the body's name); None for a star or anything else."""
    title = finding.get("title")
    shown = title.split(" (")[0].strip() if isinstance(title, str) else ""
    ident = finding.get("id")
    if shown in _BODY_METHODS and ident in (f"finding-predicted-{shown.lower()}", f"finding-observed-{shown.lower()}"):
        return shown
    return None


@dataclass(frozen=True)
class _StaticTarget:
    key: str
    label: str
    ids: tuple[str, ...]
    bayer: str | None = None
    flamsteed: str | None = None
    is_moon: bool = False


@dataclass(frozen=True)
class _MatchedTarget:
    index: int | None
    label: str
    key: str
    is_moon: bool = False


# The planets the ephemeris computes (contract EPHEMERIS_BODIES) that the predicted sky never places (PREDICTED_BODIES in
# services/science/predicted_sky.py): an answer about one says the app does not predict where it is (DECIDED-BY-LEAD
# 24 Nov 20:16). tests/integration/test_voice_unpredicted_bodies.py keeps it equal to the two lists.
UNPREDICTED_BODIES: tuple[str, ...] = ("Mercury", "Neptune")
# The bodies the predicted sky places (PREDICTED_BODIES in services/science/predicted_sky.py), as the answer's targets
# name them: one asked of a file that gives nothing to predict it from says so (C38, no_prediction_sentence).
# tests/integration/test_voice_no_place_bodies.py keeps it equal to that list.
PREDICTED_BODY_LABELS: tuple[str, ...] = tuple(names.ascii_capitalized(key) for key in intent.PREDICTED_BODY_KEYS)
_EXTRA_SOLAR_BODIES: tuple[tuple[str, str], ...] = (
    ("mercury", "Mercury"),
    ("neptune", "Neptune"),
    ("pluto", "Pluto"),
)
# An abbreviation after a number reads as a Flamsteed star only as the IAU writes it ("119 Tau"), since in lower case
# many are words ("50 per cent", "3 men"); "Oct" never does, as after a number it is the month
_DATE_ABBRS = frozenset({"Oct"})
_CANON_LETTER = {lower_case(name): name for _, _, name in DESIGNATION_LETTERS}
_CANON_GENITIVE = {lower_case(gen): gen for _, _, gen in DESIGNATION_CONSTELLATIONS}
_ABBR_BY_GENITIVE = {lower_case(gen): abbr for abbr, _, gen in DESIGNATION_CONSTELLATIONS}
_IAU_ABBRS = [abbr for abbr, _, _ in DESIGNATION_CONSTELLATIONS if abbr not in _DATE_ABBRS]


def _alt_lower(items: list[str]) -> str:
    return "|".join(re.escape(w) for w in sorted(items, key=lambda s: (-len(s), s)))


_BAYER_QUERY_RE = re.compile(
    rf"\b(?P<letter>{_alt_lower(list(_CANON_LETTER))})(?P<digit>{_alt_lower([d for d, _ in DESIGNATION_INDICES])})?\s+(?P<gen>{_alt_lower(list(_CANON_GENITIVE))})\b",
    re.ASCII,
)
_FLAMSTEED_QUERY_RE = re.compile(
    rf"\b(?P<num>[1-9]\d{{0,2}})\s+(?P<const>{_alt_lower(list(_ABBR_BY_GENITIVE))})\b",
    re.ASCII,
)
_FLAMSTEED_ABBR_QUERY_RE = re.compile(rf"\b(?P<num>[1-9]\d{{0,2}})\s+(?P<const>{_alt_lower(_IAU_ABBRS)})\b", re.ASCII)
_NGC_IC_QUERY_RE = re.compile(r"\b(?P<cat>ngc|ic)\s*0*(?P<num>[1-9]\d*[a-z]*)\b", re.ASCII)


@lru_cache(maxsize=1)
def _static_targets() -> tuple[tuple[tuple[re.Pattern[str], _StaticTarget], ...], dict[str, tuple[str, str]]]:
    entries: list[tuple[str, re.Pattern[str], _StaticTarget]] = []
    seen_spoken: set[str] = set()

    for spoken, finding_id in intent._STAR_NAMES.items():
        pred_id = finding_id if finding_id.startswith("finding-predicted-") else finding_id.replace("finding-", "finding-predicted-", 1)
        shown = intent._SHOWN_NAMES[spoken]
        seen_spoken.add(spoken)
        entries.append((spoken, names.name_pattern(spoken), _StaticTarget(finding_id, shown, (finding_id, pred_id))))

    for body_key in intent.PREDICTED_BODY_KEYS:
        fid = f"finding-predicted-{body_key}"
        shown = names.ascii_capitalized(body_key)
        seen_spoken.add(body_key)
        entries.append((body_key, names.whole_word(body_key), _StaticTarget(fid, shown, (fid,), is_moon=(body_key == "moon"))))

    for spoken, shown in _EXTRA_SOLAR_BODIES:
        fid = f"finding-predicted-{spoken}"
        seen_spoken.add(spoken)
        entries.append((spoken, names.whole_word(spoken), _StaticTarget(fid, shown, (fid,))))

    for raw_label, spoken_list in names.UNBAKED_OBJECTS.items():
        clean_label = raw_label.removeprefix("the ")
        row_code = names.UNBAKED_DEEP_SKY_ROWS.get(raw_label)
        fids = (deep_sky_catalog.finding_id(row_code),) if row_code is not None else ()
        key = fids[0] if fids else f"unbaked:{lower_case(clean_label)}"
        for sp in spoken_list:
            if sp not in seen_spoken:
                seen_spoken.add(sp)
                entries.append((sp, names.whole_word(sp), _StaticTarget(key, clean_label, fids)))

    table, at = deep_sky_catalog.table_and_columns()
    by_code: dict[str, tuple[str, str]] = {}
    common_counts: dict[str, int] = {}
    candidate_rows = deep_sky_catalog._candidate_rows()
    for row in candidate_rows:
        for cn in row[at["commonNames"]] or []:
            low = lower_case(cn)
            common_counts[low] = common_counts.get(low, 0) + 1

    for row in candidate_rows:
        row_name = row[at["name"]]
        fid = deep_sky_catalog.finding_id(row_name)
        disp = deep_sky_catalog.display_name(row_name, row[at["commonNames"]] or [])
        low_code = lower_case(row_name)
        by_code[low_code] = (fid, disp)
        unpadded = re.sub(r"^(ngc|ic)0+(\d)", r"\1\2", low_code)
        by_code.setdefault(unpadded, (fid, disp))

        for cn in row[at["commonNames"]] or []:
            sp = lower_case(cn)
            if sp in seen_spoken or (" " not in sp and common_counts.get(sp, 0) > 1):
                continue
            seen_spoken.add(sp)
            entries.append((sp, names.whole_word(sp), _StaticTarget(fid, disp, (fid,))))

        messier = row[at["messier"]]
        if messier is not None:
            m_num = int(messier)
            m_key = f"messier {m_num}"
            if m_key not in seen_spoken:
                seen_spoken.add(m_key)
                entries.append(
                    (m_key, re.compile(rf"\b(?:messier\s+|m){m_num}\b", re.ASCII), _StaticTarget(fid, disp, (fid,)))
                )

    ordered = tuple(
        (pattern, spec) for _sp, pattern, spec in sorted(entries, key=lambda item: (-len(item[0]), item[0]))
    )
    return ordered, by_code


def _finding_flamsteed_long(finding: dict[str, Any]) -> str | None:
    num = _get(finding, ("catalogRef", "flamsteedNumber"))
    const = _get(finding, ("catalogRef", "constellation"))
    if isinstance(num, (int, float)) and not isinstance(num, bool) and isinstance(const, str):
        return flamsteed_long_designation(num, const)
    return None


def _match_finding(spec: _StaticTarget, findings: list[dict[str, Any]]) -> int | None:
    low_label = lower_case(spec.label)
    for index, finding in enumerate(findings):
        fid = finding.get("id")
        if fid in spec.ids:
            return index
        common = _get(finding, ("catalogRef", "commonName"))
        if isinstance(common, str) and lower_case(common) == low_label:
            return index
        # A designation's label is the designation itself, so a title that is the designation matched just above
        title = finding.get("title")
        if isinstance(title, str) and lower_case(title) == low_label:
            return index
        if spec.bayer is not None and _get(finding, ("catalogRef", "bayerDesignation")) == spec.bayer:
            return index
        if spec.flamsteed is not None and _finding_flamsteed_long(finding) == spec.flamsteed:
            return index
    if spec.is_moon:
        for index, finding in enumerate(findings):
            if finding.get("id") == "finding-observed-moon":
                return index
    return None


def _named_targets(question: str, solution: dict[str, Any] | None) -> list[_MatchedTarget]:
    """Every target named in `question`, in the order spoken, resolved against `solution['findings']` when present."""
    findings: list[dict[str, Any]] = list((solution or {}).get("findings") or [])
    rest = _lowered(question)
    static_list, by_code = _static_targets()
    raw_hits: list[tuple[int, _StaticTarget]] = []

    def take_spans(spans: list[tuple[int, int]], spec: _StaticTarget) -> None:
        nonlocal rest
        for start, end in spans:
            raw_hits.append((start, spec))
            rest = names.blank(rest, start, end)

    for pattern, spec in static_list:
        spans = [m.span() for m in pattern.finditer(rest)]
        if spans:
            take_spans(spans, spec)

    for match in list(_NGC_IC_QUERY_RE.finditer(rest)):
        start, end = match.span()
        if rest[start:end].strip() == "":
            continue
        cat = match.group("cat").upper()
        num = match.group("num").upper()
        lookup = f"{cat.lower()}{num.lower()}"
        fid, disp = by_code.get(lookup, (f"finding-openngc-{cat}{num}", f"{cat} {num}"))
        take_spans([(start, end)], _StaticTarget(fid, disp, (fid,)))

    for match in list(_BAYER_QUERY_RE.finditer(rest)):
        start, end = match.span()
        if rest[start:end].strip() == "":
            continue
        digit = match.group("digit") or ""
        canon = f"{_CANON_LETTER[match.group('letter')]}{digit} {_CANON_GENITIVE[match.group('gen')]}"
        take_spans([(start, end)], _StaticTarget(f"bayer:{canon}", canon, (), bayer=canon))

    for match in list(_FLAMSTEED_QUERY_RE.finditer(rest)):
        start, end = match.span()
        if rest[start:end].strip() == "":
            continue
        canon_flam = flamsteed_long_designation(int(match.group("num")), _ABBR_BY_GENITIVE[match.group("const")])
        if canon_flam is not None:
            take_spans([(start, end)], _StaticTarget(f"flamsteed:{canon_flam}", canon_flam, (), flamsteed=canon_flam))

    # The abbreviation in its IAU case, read from the words as written, at the same places as the lowered ones
    cased = fold(VOICE_GRAMMAR, question).strip(intent._JAVASCRIPT_TRIM)
    if len(cased) == len(rest):
        for match in list(_FLAMSTEED_ABBR_QUERY_RE.finditer(cased)):
            start, end = match.span()
            if rest[start:end] != lower_case(cased[start:end]):
                continue
            canon_flam = flamsteed_long_designation(int(match.group("num")), match.group("const"))
            if canon_flam is not None:
                take_spans([(start, end)], _StaticTarget(f"flamsteed:{canon_flam}", canon_flam, (), flamsteed=canon_flam))

    for index, finding in enumerate(findings):
        title = finding.get("title")
        if isinstance(title, str) and len(title.strip()) >= 3:
            pat = names.whole_word(title.strip())
            spans = [m.span() for m in pat.finditer(rest)]
            if spans:
                fid = str(finding.get("id") or f"finding-idx-{index}")
                take_spans(spans, _StaticTarget(fid, title.strip(), (fid,)))

    if raw_hits:
        for pattern, named in intent._EVERYDAY_BARE_TABLE:
            spans = [m.span() for m in pattern.finditer(rest)]
            if spans:
                pred_id = named.finding_id.replace("finding-", "finding-predicted-", 1)
                take_spans(spans, _StaticTarget(named.finding_id, named.label, (named.finding_id, pred_id)))

    raw_hits.sort(key=lambda hit: hit[0])
    unique: list[_MatchedTarget] = []
    seen_indices: set[int] = set()
    seen_keys: set[str] = set()
    for _pos, spec in raw_hits:
        idx = _match_finding(spec, findings)
        if idx is not None:
            if idx in seen_indices:
                continue
            seen_indices.add(idx)
        else:
            if spec.key in seen_keys:
                continue
            seen_keys.add(spec.key)
        unique.append(_MatchedTarget(index=idx, label=spec.label, key=spec.key, is_moon=spec.is_moon))
    return unique


def _target(question: str, solution: dict[str, Any], selected: str | None) -> tuple[int | None, str | None]:
    """The index of the finding the words are about, and the name said when no finding has it. A request that names
    more than one thing is refused before this is asked."""
    findings = solution.get("findings") or []
    matched = _named_targets(question, solution)
    if matched:
        return matched[0].index, (None if matched[0].index is not None else matched[0].label)
    if selected is not None:
        for index, finding in enumerate(findings):
            if finding.get("id") == selected:
                return index, None
    return None, None


def readable(amount: float, bounds: tuple[float, float] | None = None) -> str:
    """A number as a person reads it, never with an exponent, and no more exact than its stored bounds allow.

    With bounds, it is rounded to the largest power of ten that is not more than half the bounds' width (the bounds
    say the value is known to about that much either way, so a finer figure says more than the data); with none, to
    FIGURES_WITHOUT_BOUNDS significant figures. Thousands are written with commas.

    The half width is read off the bounds as the decimals they are stored as (each float's repr, as the amount is),
    exactly: a float logarithm of a float difference moved the step by a factor of ten where the half width lies a hair
    either side of a power of ten (it said 300,000 for 340,000, and 5.00 for 4.9 to 5.1; AUDIT's verdict steptest.md)."""
    if amount == 0:
        return "0"
    if bounds is not None and bounds[1] > bounds[0]:
        # Wide enough that the difference of any two doubles' reprs is exact, so the leading digit is the true one
        with localcontext() as exact:
            exact.prec = EXACT_DIGITS
            exp = ((Decimal(repr(bounds[1])) - Decimal(repr(bounds[0]))) / 2).adjusted()
    else:
        exp = math.floor(math.log10(abs(amount))) - FIGURES_WITHOUT_BOUNDS + 1
    places = max(0, -exp)
    step = Decimal(10) ** exp
    rounded = (Decimal(repr(amount)) / step).quantize(Decimal(1), rounding=ROUND_HALF_EVEN) * step
    return f"{rounded:,.{places}f}"


def kilometres(km: float) -> str:
    """A Solar System distance as a person reads it, to three significant figures: "368,000 kilometres", "152 million
    kilometres", "1.28 billion kilometres" (answers-true-two, [proposed] to UIUX 13:20)."""
    for scale, word in ((1e9, " billion"), (1e6, " million")):
        if km >= scale * 0.9995:
            return f"{float(f'{km / scale:.3g}'):g}{word} kilometres"
    return f"{float(f'{km:.3g}'):,.0f} kilometres"


def _plural(count: int, one: str, many: str) -> str:
    return f"{count:,} {one if count == 1 else many}"


def _sentence(kind: str, statements: list[dict[str, Any]], name: str, finding: dict[str, Any] | None,
              noun: str = "photo", status: str | None = None) -> tuple[str, list[str]]:
    """The sentence a person reads, and the quantities it speaks of, naming the recording by its noun; `status` is the
    solution's, which says whether its matched stars are named (calibrated)."""
    by = {s["quantity"]: s["value"] for s in statements}

    def number(quantity: str) -> float:
        return by[quantity]["amount"]

    def fitted(spoken: list[str], *choices: str) -> tuple[str, list[str]]:
        # The first form that fits with the class words its spoken values take already on (the answer adds them):
        # a name short enough alone but not with "Predicted, not measured: " gives way to the form after it
        classes = {s["evidenceClass"] for s in statements if s["quantity"] in spoken}
        fits = [c for c in choices if contract.utf16_length(c) <= contract.ANSWER_SENTENCE_MAX_UTF16]
        return next((c for c in fits if _class_worded(c, classes) is not None), fits[0] if fits else SENTENCE_TOO_LONG), spoken

    if kind == "identity":
        thing = by.get("name", {}).get("text")
        if isinstance(thing, str):
            # Up to its bracket, as the app parser reads a title; the Moon and the Sun with their article
            thing = thing.split(" (")[0].strip() or thing
            thing = f"the {thing}" if thing in ("Moon", "Sun") else thing
            # A deep-sky common name with its article: "That is the Eagle Nebula." (UIUX-answers-true-two-READY.md 4)
            thing = f"{deep_sky_article(thing)}{thing}" if _is_deep_sky(finding) else thing
        kind_word = by.get("object_type", {}).get("text", "").replace("_", " ")
        spoken = [q for q in ("name", "object_type") if q in by]
        long_form = f"That is a {kind_word} whose name is too long to say here." if kind_word else SENTENCE_TOO_LONG
        return fitted(spoken, f"That is {thing}." if thing else f"That is a {kind_word}.", long_form)
    if kind == "distance":
        given = next(s for s in statements if s["quantity"] == "distance")
        if given["source"]["kind"] == "ephemeris":
            # A body of the Solar System, in kilometres for a person (answers-true-two, [proposed] to UIUX 13:20)
            said = f"about {kilometres(given['value']['amount'] * AU_KM)} away."
            return fitted(["distance"], f"{name} was {said}", f"It was {said}")
        pc = number("distance")
        cited = given["source"]["path"]
        stored = _get(finding, tuple(cited[2:-1])) if finding is not None else None
        bounds = (stored["lower"], stored["upper"]) if isinstance(stored, dict) and _numbers(stored.get("lower"), stored.get("upper")) else None
        ly_bounds = (bounds[0] * PARSEC_LIGHT_YEARS, bounds[1] * PARSEC_LIGHT_YEARS) if bounds else None
        said = f"about {readable(pc, bounds)} parsecs away, about {readable(pc * PARSEC_LIGHT_YEARS, ly_bounds)} light years."
        return fitted(["distance"], f"{name} is {said}", f"It is {said}")
    if kind == "brightness":
        if "apparent_magnitude" in by:
            mag = f"{number('apparent_magnitude'):.2f}"
            return fitted(["apparent_magnitude"], f"{name} shines at magnitude {mag}.", f"It shines at magnitude {mag}.")
        times = _plural(round(number("detection_snr")), "time", "times")
        return fitted(["detection_snr"], f"{name} stands {times} above the {noun}'s noise.",
                      f"It stands {times} above the {noun}'s noise.")
    if kind == "colour_temperature":
        if "colour_index_bp_rp" in by:
            colour = f"{number('colour_index_bp_rp'):.2f}"
            return fitted(["colour_index_bp_rp"], f"{name} has a BP minus RP colour of {colour}.",
                          f"Its BP minus RP colour is {colour}.")
        return fitted(["spectral_type"], f"{name} is of spectral type {by['spectral_type']['text']}.",
                      "Its spectral type is in the catalog.")
    if kind == "constellation":
        where = constellation_name(by["constellation"]["text"])
        return fitted(["constellation"], f"{name} is in {where}.",
                      f"It is in {where}.", "Its constellation is in the catalog.")
    if kind == "sky_position":
        if "altitude" in by and "azimuth" in by:
            up, around = f"{number('altitude'):.1f}", f"{number('azimuth'):.1f}"
            return fitted(["altitude", "azimuth"], f"{name} was {up} degrees up, at azimuth {around} degrees.",
                          f"It was {up} degrees up, at azimuth {around} degrees.")
        if "right_ascension" in by and "declination" in by:
            # Both sky coordinates when no place is held: half a position is no position (UIUX-position-words-READY.md)
            ra, dec = f"{number('right_ascension'):.2f}", f"{number('declination'):.2f}"
            said = f"right ascension {ra} degrees, declination {dec} degrees."
            return fitted(["right_ascension", "declination"], f"{name} lies at {said}", f"It lies at {said}",
                          f"R{said[1:]}")
        if "right_ascension" in by:
            ra = f"{number('right_ascension'):.2f}"
            return fitted(["right_ascension"], f"{name} lies at right ascension {ra} degrees.",
                          f"It lies at right ascension {ra} degrees.")
        if "declination" in by:
            dec = f"{number('declination'):.2f}"
            return fitted(["declination"], f"{name} lies at declination {dec} degrees.",
                          f"It lies at declination {dec} degrees.")
        if "altitude" in by:
            up = f"{number('altitude'):.1f}"
            return fitted(["altitude"], f"{name} was {up} degrees up.", f"It was {up} degrees up.")
        around = f"{number('azimuth'):.1f}"
        return fitted(["azimuth"], f"{name} was at azimuth {around} degrees.", f"It was at azimuth {around} degrees.")
    if kind == "photo_contents":
        # No count of measured points is said (star-count-voice-one; UIUX-starcount-READY.md F4, DECIDED-BY-LEAD 29 Nov
        # 16:47): on the owner's photos about one measured point in twelve has a catalog star under it, so the count
        # said is the named stars'. A held detected count is the star search's, which every upload's solve runs
        # first (services/ingest/jobs.py; predicted_sky.complete_sky keeps its count): with no named star, the
        # no-match line by the solver's own floor, no number; with none held, the answer as it was
        named = status == "calibrated" and "matched_star_count" in by and number("matched_star_count") >= 1
        if "detected_source_count" in by and not named:
            few = number("detected_source_count") < SOLVER_MIN_DETECTIONS
            return fitted(["detected_source_count"], NO_MATCH_TOO_FEW if few else NO_MATCH)
        matched_text = _plural(int(number("matched_star_count")), "star", "stars")
        return fitted(["matched_star_count"], f"This {noun} has {matched_text} matched to catalog stars.")
    if kind == "confidence":
        status = by["solution_status"]["text"].replace("_", " ")
        if "matched_star_count" in by:
            matched = _plural(int(number("matched_star_count")), "matched star", "matched stars")
            return fitted(["solution_status", "matched_star_count"], f"The sky is {status}, from {matched}.")
        return fitted(["solution_status"], f"The sky is {status}.")
    if kind == "moon_phase":
        lit = f"{number('illuminated_fraction') * 100:.0f}"
        return fitted(["illuminated_fraction", "moon_phase_name"],
                      f"The Moon was {lit} percent lit, {by['moon_phase_name']['text']}.")
    raise ValueError(f"no sentence for {kind}")


def _numbers(*values: Any) -> bool:
    return all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in values)


# The first words of a sentence that lower-case after the class words; a name keeps its capital
_LOWERED_OPENERS = ("That ", "It ", "Its ", "The ", "This ", "Right ascension ")


def _class_worded(sentence: str, classes: set[str]) -> str | None:
    """The sentence with the words that say a spoken value is predicted or simulated (simulated first: a drawn thing
    is drawn, whatever else), the sentence itself when it takes none, or None when they do not fit with it."""
    for evidence in ("simulated", "predicted"):
        if evidence in classes:
            body = sentence[0].lower() + sentence[1:] if sentence.startswith(_LOWERED_OPENERS) else sentence
            said = CLASS_WORDS[evidence] + body
            return said if contract.utf16_length(said) <= contract.ANSWER_SENTENCE_MAX_UTF16 else None
    return sentence


def with_class_words(sentence: str, classes: set[str]) -> str:
    """The sentence with its class words when they fit; else the shortest form that still says so."""
    worded = _class_worded(sentence, classes)
    if worded is not None:
        return worded
    evidence = "simulated" if "simulated" in classes else "predicted"
    return CLASS_WORDS[evidence] + "the value is in the answer's statements."


def answer_question(question: str, solution: dict[str, Any] | None, selected: str | None = None, *,
                    noun: str = "photo") -> dict[str, Any]:
    """The contract VoiceAnswer to `question` about the recording whose stored solution is `solution` (None when none
    is stored), with `selected` the finding in view, if any, every sentence naming the recording by `noun` (NOUNS)."""
    if noun not in NOUNS:
        raise ValueError("a recording is named a photo or a clip")
    unanswerable = contract.UNANSWERABLE_QUESTION_KIND
    asked, negated = asked_kinds(question)
    if not asked and _WHAT_IS_NAMED.search(_lowered(question)) and _named_targets(question, solution):
        asked = {_WIDE_KIND}
    if ranks_or_relates(question):
        return _refused(unanswerable, "outside_the_data", solution, sentence=SENTENCE_RANKS, noun=noun)
    if len(asked) > 1:
        return _refused(unanswerable, "outside_the_data", solution, sentence=SENTENCE_TWO_KINDS, noun=noun)
    if not asked:
        told = file_fact_sentence(question, solution, noun) if not negated else None
        return _refused(unanswerable, "outside_the_data", solution,
                        sentence=SENTENCE_ONLY_NEGATED if negated else told, noun=noun)
    kind = next(iter(asked))
    said_targets = _named_targets(question, solution)
    if len(said_targets) > 1:
        return _refused(unanswerable, "outside_the_data", solution, sentence=SENTENCE_TWO_NAMES, noun=noun)
    if kind == "moon_phase" and any(not each.is_moon for each in said_targets):
        return _refused(unanswerable, "outside_the_data", solution, noun=noun)
    # The Moon's phase needs only the capture time, not the sky: a file whose solve worked out no sky but holds its time
    # is answered it from that time, as a worked out one is (DECIDED-BY-LEAD 27 Nov 21:22)
    phase_from_time = kind == "moon_phase" and solution is not None and isinstance(solution.get("observedAtUTC"), str)
    if solution is None or (solution.get("status") in UNSOLVED and not phase_from_time):
        # A body the predicted sky places, asked of a file whose solve says it gives no time or place to predict it
        # from, says that lasting reason first: no solve could place it (C38u). Only the questions about a named
        # thing, where C38 answers on a worked out sky; every other keeps the sky not worked out
        if solution is not None and kind != "moon_phase" and kind not in SOLUTION_PATHS:
            missing = _target(question, solution, selected)[1]
            unpredicted = no_prediction_sentence(missing, solution, noun) if missing is not None else None
            if unpredicted is not None:
                return _refused(kind, "no_time_or_place", solution, sentence=unpredicted, noun=noun)
        # The Moon's phase needs only the capture time: a file whose solve says it has none says that first (C38p)
        if solution is not None and kind == "moon_phase" and _says_no_time(solution):
            return _refused(kind, "no_time_or_place", solution, noun=noun)
        return _refused(kind, "photo_not_solved", solution, noun=noun)
    statements: list[dict[str, Any]] = []
    name = "It"
    finding: dict[str, Any] | None = None
    missing = None
    if kind == "moon_phase":
        moment = solution.get("observedAtUTC")
        if not isinstance(moment, str):
            zoneless = SENTENCE_PHASE_NO_ZONE if _says_zoneless(solution) else None
            return _refused(kind, "no_time_or_place", solution, sentence=zoneless, noun=noun)
        try:
            statements = moon_statements(moment)
        except ValueError:
            return _refused(kind, "no_time_or_place", solution, noun=noun)
    elif kind in SOLUTION_PATHS:
        for path in SOLUTION_PATHS[kind]:
            row = _row(path, finding=False)
            # A count of stars matched to the catalog is catalog matched evidence, which only a sky whose held-out
            # check passed has (voice-matched-class-one, DECIDED-BY-LEAD 29 Nov 18:59; the solution contract's own
            # condition for a catalog_matched finding): on any other sky it is not stated
            if row is not None and contract.CLASS_RULES[row["rule"]].get("solution") == "catalog_matched" and \
                    _get(solution, ("quality", "passedIndependentVerification")) is not True:
                continue
            statement = _statement({"kind": "solution"}, row, _get(solution, path), list(path)) if row else None
            if statement is not None:
                statements.append(statement)
    else:
        index, missing = _target(question, solution, selected)
        if missing is not None:
            unpredicted = no_prediction_sentence(missing, solution, noun)
            if unpredicted is not None:
                return _refused(kind, "no_time_or_place", solution, sentence=unpredicted, noun=noun)
            # A body the predicted sky places that it did not place here, being below the horizon at the file's time
            # and place, is answered where the ephemeris puts it and how far, as the screen's own sentence places the
            # Sun (answers-true-two); any other kind about it, its azimuth, right ascension, declination or coordinates
            # asked by name (no sentence says them of a body the solve did not place), and a name the predicted sky
            # never places, is not found, as on main
            placed = ephemeris_statements(missing, kind, solution, {"kind": "ephemeris_body", "body": missing}) \
                if missing in PREDICTED_BODY_LABELS and not (kind == "sky_position" and asks_coordinates(question)) else []
            if not placed:
                return _refused(kind, "not_found_in_this_sky", solution, missing, noun=noun)
            statements = placed
            name = f"The {missing}" if missing in ("Moon", "Sun") else missing
        elif index is None:
            # Nothing selected and nothing named: the app's decided sentence for it, the one its own parser says
            # (the contract's nothing_in_view), not that the data holds no value (answers-true-two)
            if selected is None:
                return _refused(kind, "not_in_the_data", solution,
                                sentence=contract.refusal_sentence({"kind": "nothing_in_view"}), noun=noun)
            return _refused(kind, "not_in_the_data", solution, noun=noun)
        else:
            finding = solution["findings"][index]
            subject = {"kind": "finding", "findingId": finding["id"], "evidenceClass": finding["evidenceClass"]}
            common = _get(finding, ("catalogRef", "commonName"))
            title = finding.get("title")
            # The finding by its title, the one its card shows (DECIDED-BY-LEAD 24 Nov 18:46): the common-name field holds the
            # catalog id wherever the IAU names file has no name. Up to its bracket, as the app parser reads a title
            # (packages/observation/src/voiceParser.ts spokenNamesOf), so "Moon (Predicted Ephemeris)" is "Moon"
            shown = title.split(" (")[0].strip() if isinstance(title, str) else ""
            # The Moon and the Sun take their article in a sentence ("The Moon was 32.2 degrees up"; after the class
            # words, "the Moon"), as the app's refusals name them; a planet takes none (body-identity-one)
            shown = f"The {shown}" if shown in ("Moon", "Sun") else shown
            # A deep-sky common name takes its article by UIUX's rule, "The" at a sentence's start; a name that
            # already begins with "the" takes the capital there (answers-true-two, UIUX-answers-true-two-READY.md item 4)
            if _is_deep_sky(finding):
                shown = f"The {shown}" if deep_sky_article(shown) else f"The {shown[4:]}" if lower_case(shown).startswith("the ") else shown
            name = shown if shown else common if isinstance(common, str) else "It"
            for path in FINDING_PATHS[kind]:
                row = _row(path, finding=True)
                statement = _statement(subject, row, _get(finding, path), ["findings", index, *path]) if row else None
                if statement is not None:
                    if kind in _ONE_OF and any(s["quantity"] == statement["quantity"] for s in statements):
                        continue
                    statements.append(statement)
            # A body the solve placed holds no distance of its own (only its subtitle's rounded figure): the ephemeris's
            # own for the file's time and place, as the backend's explanation already says it (answers-true-two)
            body = _body_of(finding)
            if body is not None and not any(s["quantity"] in contract.QUESTION_QUANTITIES[kind] for s in statements):
                statements.extend(ephemeris_statements(body, kind, solution, subject))
    answering = contract.QUESTION_QUANTITIES[kind]
    if not any(s["quantity"] in answering for s in statements):
        return _refused(kind, "not_in_the_data", solution, noun=noun)
    body = missing if missing is not None else \
        _body_of(finding) if finding is not None else None
    altitude = next((s for s in statements if s["quantity"] == "altitude"), None)
    if kind == "sky_position" and body is not None and altitude is not None and not asks_coordinates(question):
        # A body of the Solar System asked where or how high, where the screen places the Sun: above or below the
        # horizon in whole degrees, and only the height its sentence speaks of (answers-true-two,
        # UIUX-answers-true-two-READY.md item 2)
        sentence, spoken = horizon_sentence(name, altitude["value"]["amount"], sun=body == "Sun"), ["altitude"]
        statements = [altitude]
    else:
        sentence, spoken = _sentence(kind, statements, name, finding, noun, status=solution.get("status"))
    if kind == "photo_contents":
        # The answer carries what its sentence rests on and nothing more, since the panel draws each statement as a
        # line (DECIDED-BY-LEAD 29 Nov 17:00): a calibrated sky's matched count alone, and with no star named the
        # detected count the no-match line rests on, which the panel draws with its tag and source and no number
        statements = [s for s in statements if s["quantity"] in spoken]
    classes = {s["evidenceClass"] for s in statements if s["quantity"] in spoken}
    answer = {"status": "answered", "question": kind, "observationSolutionId": solution["id"],
              "sentence": with_class_words(sentence, classes), "statements": statements[: contract.ANSWER_STATEMENTS_MAX]}
    contract.VOICE_ANSWER.validate_python(answer)
    return answer


_PATTERNS = [(kind, re.compile(r"\b(?:" + "|".join(re.escape(p) for p in sorted(phrases, key=len, reverse=True)) + r")\b",
                               re.ASCII)) for kind, phrases in QUESTION_PHRASES]
