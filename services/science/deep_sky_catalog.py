"""OpenNGC catalog constants, cached table access, designation formatting, and reference builders."""

from __future__ import annotations

from functools import lru_cache
from itertools import combinations
import json
import math
from pathlib import Path
import re
from typing import Any

OPENNGC_PATH = Path(__file__).resolve().parents[2] / "apps" / "web" / "public" / "catalog" / "deepsky" / "openngc.json"
OPENNGC_PROVIDER = "OpenNGC"
OPENNGC_CITATION = "OpenNGC, Mattia Verga (github.com/mattiaverga/OpenNGC), CC BY-SA 4.0"
OPENNGC_LICENCE_NOTE = "OpenNGC CC BY-SA 4.0"
DUPLICATE_TYPE = "Dup"
NONEXISTENT_TYPE = "NonEx"
# The larger of OpenNGC's two printed precisions on the sky: 0.01 s of right ascension (0.15 arcsec at the equator)
POSITION_PRECISION_ARCSEC = 0.15
VERIFICATION_METHOD = (
    "OpenNGC catalog position projected through the solved WCS, which passed held-out verification; not measured "
    "in the image"
)
# For an object the predicted sky lists above the horizon, placed from its catalog centre for a time and place
SKY_VERIFICATION_METHOD = (
    "OpenNGC catalog position placed for the recorded time and place by the predicted sky; not measured in the image"
)
LIMITATIONS = (
    "Catalog centre from OpenNGC (J2000), projected through the solved WCS: nothing about the object is measured "
    "in the image.",
    "An extended object is marked at its catalog centre; its outline is not drawn from the image.",
    "Coordinates printed to 0.15 arcsec in OpenNGC; it gives no accuracy per row.",
    "The centre of a large or diffuse object is a convention, known far less precisely than its printed coordinates.",
)
_DESIGNATION = re.compile(r"^(NGC|IC)0*(\d.*)$")
_CROSS_REFERENCE_COLUMNS = (("NGC", "ngc"), ("IC", "ic"))
# A catalog short form in OpenNGC's common names is written in full only where a named reference read live writes
# that full name for that object, in the form it writes (DECIDED-BY-LEAD 2026-11-26 23:39, 23:54 and 2026-11-27 00:11,
# star-names-one): SIMBAD's identifiers (read from its Harvard mirror) write none of them in full, so each entry is
# the object's own Wikipedia article (its title or first sentence), Stellarium's deep-sky names file
# (`nebulae/default/names.dat` at commit 21325c29), read on 26 Nov 2026, or the Caldwell catalogue's list of names
# (Wikipedia's "Caldwell catalogue" list and SEDS's copy of Moore's list), read on 27 Nov 2026 (star-names-two). Row:
# (OpenNGC's first common name, the name written, its reference). Every other common name is shown as OpenNGC gives it.
FULL_NAMES: dict[str, tuple[str, str, str]] = {
    "IC2944": ("lam Cen Nebula", "Lambda Centauri Nebula", "en.wikipedia.org/wiki/IC_2944, first sentence"),
    "IC4715": (
        "Small Sgr Star Cloud", "Small Sagittarius Star Cloud", "en.wikipedia.org/wiki/Small_Sagittarius_Star_Cloud, title"
    ),
    "NGC0104": ("47 Tuc Cluster", "47 Tucanae", "en.wikipedia.org/wiki/47_Tucanae, title"),
    "NGC2070": ("30 Dor Cluster", "30 Doradus Cluster", "Stellarium nebulae/default/names.dat, NGC 2070"),
    "IC0443": ("Gem A", "Gemini A", "Stellarium nebulae/default/names.dat, IC 443"),
    "IC2391": ("omi Vel Cluster", "Omicron Velorum Cluster", "en.wikipedia.org/wiki/Caldwell_catalogue, C85"),
    "NGC6087": ("S Nor Cluster", "S Normae Cluster", "Caldwell catalogue C89, Wikipedia's list and SEDS's"),
}


@lru_cache(maxsize=1)
def openngc_table() -> dict[str, Any]:
    """The baked OpenNGC table, read once."""
    return json.loads(OPENNGC_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=4)
def _index_columns(columns: tuple[str, ...]) -> dict[str, int]:
    return {column: i for i, column in enumerate(columns)}


def table_and_columns() -> tuple[dict[str, Any], dict[str, int]]:
    """Return the active OpenNGC table and its cached column-name-to-index map."""
    table = openngc_table()
    return table, _index_columns(tuple(table["columns"]))


def finding_id(name: str) -> str:
    """`finding-openngc-` and the row's name, with a space (a component suffix such as ' NED01') as a hyphen."""
    return "finding-openngc-" + name.replace(" ", "-")


# A deep-sky name takes its source's first English name (DECIDED-BY-LEAD 2026-11-27 22:48, names-english-one): a
# common name OpenNGC gives a row in another language is passed over for the row's next. Of the 151 rows of the
# baked table with common names, NGC 6705's first is the one not in English, French for "the cluster of Sobieski's
# shield", before "Wild Duck Cluster" [tested: every row's names read, .lanetools/namesenglish/out_rows.txt in this
# lane's worktree]. Row: (the name, its language).
NOT_ENGLISH: dict[str, tuple[str, str]] = {
    "NGC6705": ("Amas de l'Ecu de Sobieski", "French"),
}


def display_name(name: str, common_names: list[str]) -> str:
    """The first common name in English (`NOT_ENGLISH` names the rest; written in full where `FULL_NAMES` holds that
    row with that name), else the NGC or IC designation written plainly ('NGC 1976'), else the row's name."""
    held = NOT_ENGLISH.get(name)
    english = [n for n in common_names if held is None or n != held[0]]
    if english:
        entry = FULL_NAMES.get(name)
        return entry[1] if entry is not None and entry[0] == english[0] else english[0]
    match = _DESIGNATION.fullmatch(name)
    return f"{match.group(1)} {match.group(2)}" if match else name


def duplicated_name(row: list[Any], at: dict[str, int]) -> str | None:
    """The name of the row a `Dup` row stands for, from its NGC or IC cross reference, when the table holds it."""
    own = row[at["name"]]
    names = {r[at["name"]] for r in _candidate_rows()}
    for prefix, column in _CROSS_REFERENCE_COLUMNS:
        for value in row[at[column]] or []:
            candidate = f"{prefix}{value}"
            if candidate != own and candidate in names:
                return candidate
    return None


def _candidate_rows() -> list[list[Any]]:
    """Every row that can be emitted: positioned, existing, not a duplicate of another row, and not the second row of
    one named object (`second_rows_of_one_name`)."""
    table, at = table_and_columns()
    rows = [
        row
        for row in table["rows"]
        if row[at["type"]] not in (DUPLICATE_TYPE, NONEXISTENT_TYPE) and row[at["raDeg"]] is not None
    ]
    second = second_rows_of_one_name(rows, at)
    return [row for row in rows if row[at["name"]] not in second] if second else rows


# One finding for one named object listed twice (UIUX-marks-keys-READY.md part two, RULED at the lead's line stamped
# 12:09 on 30 Nov, deep-sky-one-name-one): two rows that share a shown name, one centre within half the other's major
# axis of it, are one object, and one row stands, chosen by the first of these that decides: the row with a Messier
# number; the row whose extent holds the other's centre; where each holds the other, the brighter by V, then by B (a
# magnitude OpenNGC does not give counts as fainter); the lower catalog name. Beside the Dup rule above, so every
# reader of these rows (the solve's findings, the predicted sky, the voice's names, the count) sees one. A pair whose
# two rows each carry a PGC number of their own is two galaxies that share a pair's name, not one object listed twice,
# and both stand (version two, RULED at the lead's line stamped 14:08 on 30 Nov from AUDIT-D's verdict: NGC 4039 is
# Caldwell 61). On the baked table it leaves out IC 4703 alone, which carries no identifier of its own and NGC 6611's
# very magnitudes: the Eagle Nebula stands once, as NGC 6611 (M16). The Antennae, Butterfly and Eyes pairs stay two, as
# do the Eastern Veil's two rows, 32 arcmin apart. The row that stands keeps its own catalog line: nothing names the
# row left out.
def second_rows_of_one_name(rows: list[list[Any]], at: dict[str, int]) -> frozenset[str]:
    """The names of the rows left out as the second row of one named object, among `rows`."""
    by_name: dict[str, list[list[Any]]] = {}
    for row in rows:
        common_names = row[at["commonNames"]]
        if common_names:
            by_name.setdefault(display_name(row[at["name"]], common_names), []).append(row)
    second: set[str] = set()
    for group in by_name.values():
        for a, b in combinations(group, 2):
            if _two_galaxies(a, b, at):
                continue
            if _holds(a, b, at) or _holds(b, a, at):
                second.add((b if _stands(a, b, at) is a else a)[at["name"]])
    return frozenset(second)


def _two_galaxies(a: list[Any], b: list[Any], at: dict[str, int]) -> bool:
    """Whether both rows carry a PGC number of their own, and not the same one: two galaxies."""
    numbers = [{i for i in row[at["identifiers"]] or [] if i.startswith("PGC ")} for row in (a, b)]
    return all(numbers) and not numbers[0] & numbers[1]


def _separation_arcmin(a: list[Any], b: list[Any], at: dict[str, int]) -> float:
    """The angle between two rows' catalog centres, in arcminutes (the haversine form, sound at small angles)."""
    ra_a, dec_a, ra_b, dec_b = (
        math.radians(float(value)) for value in (a[at["raDeg"]], a[at["decDeg"]], b[at["raDeg"]], b[at["decDeg"]])
    )
    h = math.sin((dec_b - dec_a) / 2) ** 2 + math.cos(dec_a) * math.cos(dec_b) * math.sin((ra_b - ra_a) / 2) ** 2
    return math.degrees(2 * math.asin(min(1.0, math.sqrt(h)))) * 60


def _holds(outer: list[Any], inner: list[Any], at: dict[str, int]) -> bool:
    """Whether `inner`'s centre lies within half `outer`'s major axis of `outer`'s centre."""
    major = outer[at["majorAxisArcmin"]]
    return major is not None and _separation_arcmin(outer, inner, at) <= float(major) / 2


def _stands(a: list[Any], b: list[Any], at: dict[str, int]) -> list[Any]:
    """Of two rows of one named object, the one that stands, by the rule above."""
    if (a[at["messier"]] is not None) != (b[at["messier"]] is not None):
        return a if a[at["messier"]] is not None else b
    if _holds(a, b, at) != _holds(b, a, at):
        return a if _holds(a, b, at) else b
    for column in ("vMag", "bMag"):
        mag_a, mag_b = a[at[column]], b[at[column]]
        if mag_a is None and mag_b is None:
            continue
        if mag_a is None or mag_b is None:
            return a if mag_b is None else b
        if float(mag_a) != float(mag_b):
            return a if float(mag_a) < float(mag_b) else b
    return a if a[at["name"]] < b[at["name"]] else b


def catalog_reference(row: list[Any]) -> dict[str, Any]:
    """The contract's CatalogReference for one OpenNGC row (packages/contracts/src/astronomy.ts)."""
    table, at = table_and_columns()
    name = row[at["name"]]
    reference: dict[str, Any] = {
        "id": f"openngc-{name.replace(' ', '-')}",
        "provider": OPENNGC_PROVIDER,
        "releaseVersion": table["release"],
        "catalogSourceId": name,
        "commonName": display_name(name, row[at["commonNames"]] or []),
        "constellation": row[at["constellation"]],
        "objectType": "deep_sky",
        "coordinateEpoch": "J2000.0",
        "raDeg": float(row[at["raDeg"]]),
        "decDeg": float(row[at["decDeg"]]),
        "citation": OPENNGC_CITATION,
    }
    if row[at["vMag"]] is not None:
        reference["apparentMagnitude"] = float(row[at["vMag"]])
    return reference


__all__ = [
    "DUPLICATE_TYPE",
    "FULL_NAMES",
    "NOT_ENGLISH",
    "LIMITATIONS",
    "NONEXISTENT_TYPE",
    "OPENNGC_CITATION",
    "OPENNGC_LICENCE_NOTE",
    "OPENNGC_PATH",
    "OPENNGC_PROVIDER",
    "POSITION_PRECISION_ARCSEC",
    "SKY_VERIFICATION_METHOD",
    "VERIFICATION_METHOD",
    "catalog_reference",
    "display_name",
    "duplicated_name",
    "finding_id",
    "openngc_table",
    "second_rows_of_one_name",
    "table_and_columns",
]
