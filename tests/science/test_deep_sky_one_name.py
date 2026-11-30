"""One finding for one named object listed twice (deep-sky-one-name-one; UIUX-marks-keys-READY.md part two, RULED at the
lead's line stamped 12:09 on 30 Nov; version two at 14:08, from AUDIT-D's verdict).

Two OpenNGC rows that share a shown name, one centre within half the other's major axis of it, are one object: one row
stands, by the first that decides of a Messier number, the extent that holds the other's centre, the brighter by V then
by B, and the lower catalog name. Two rows that each carry a PGC number of their own are two galaxies sharing a
pair's name, and both stand. The rule sits in the server's rows beside the Dup rule, so every reader agrees.
"""

from __future__ import annotations

from typing import Any

import pytest

from services.science import deep_sky_catalog as catalog
from services.science.deep_sky_selection import sky_reason

COLUMNS = ["name", "type", "raDeg", "decDeg", "majorAxisArcmin", "bMag", "vMag", "messier", "commonNames", "identifiers"]
AT = {column: i for i, column in enumerate(COLUMNS)}
# One arcminute of declination in degrees
ARCMIN = 1 / 60


def _row(name: str, dec_arcmin: float, major: float | None, *, v: float | None = None, b: float | None = None,
         messier: int | None = None, names: list[str] | None = None, ids: list[str] | None = None) -> list[Any]:
    return [name, "Neb", 180.0, dec_arcmin * ARCMIN, major, b, v, messier, ["Shared Name"] if names is None else names,
            ids or []]


def _left_out(*rows: list[Any]) -> set[str]:
    return set(catalog.second_rows_of_one_name(list(rows), AT))


def test_the_baked_table_keeps_one_row_for_each_of_its_named_objects_listed_twice() -> None:
    """UIUX's measured five: the Eagle keeps NGC 6611 (M16) alone; the Antennae, Butterfly and Eyes pairs, each two
    galaxies with their own PGC numbers (NGC 4039 is Caldwell 61), stay two; so do the Eastern Veil's two pieces, 32
    arcmin apart."""
    table, at = catalog.table_and_columns()
    before = [row for row in table["rows"]
              if row[at["type"]] not in (catalog.DUPLICATE_TYPE, catalog.NONEXISTENT_TYPE) and row[at["raDeg"]] is not None]
    assert catalog.second_rows_of_one_name(before, at) == {"IC4703"}
    standing = {row[at["name"]] for row in catalog._candidate_rows()}
    assert len(standing) == len(before) - 1
    assert {"NGC6611", "NGC4038", "NGC4039", "NGC4567", "NGC4568", "NGC4435", "NGC4438", "NGC6992", "NGC6995"} <= standing
    assert "IC4703" not in standing


def test_no_two_rows_that_stand_share_a_shown_name_with_one_centre_inside_the_other_but_two_galaxies() -> None:
    _, at = catalog.table_and_columns()
    by_name: dict[str, list[list[Any]]] = {}
    for row in catalog._candidate_rows():
        if row[at["commonNames"]]:
            by_name.setdefault(catalog.display_name(row[at["name"]], row[at["commonNames"]]), []).append(row)
    joined = [
        (a[at["name"]], b[at["name"]])
        for group in by_name.values() for i, a in enumerate(group) for b in group[i + 1:]
        if catalog._holds(a, b, at) or catalog._holds(b, a, at)
    ]
    assert sorted(joined) == [("NGC4038", "NGC4039"), ("NGC4435", "NGC4438"), ("NGC4567", "NGC4568")]
    assert all(catalog._two_galaxies(*(rows[n] for n in pair), at) for pair in joined
               for rows in [{r[at["name"]]: r for r in catalog._candidate_rows()}])


def test_a_messier_row_stands_over_a_larger_brighter_row_that_holds_it() -> None:
    assert _left_out(_row("NGC0002", 0, 120, v=4.0), _row("IC0001", 3, 5, v=6.0, messier=16)) == {"NGC0002"}


def test_the_row_whose_extent_holds_the_other_stands_over_a_brighter_one_it_holds() -> None:
    assert _left_out(_row("NGC0002", 0, 120, v=8.0), _row("IC0001", 3, 5, v=4.0)) == {"IC0001"}


@pytest.mark.parametrize(
    ("first", "second", "left_out"),
    [
        (dict(v=10.2, b=10.85), dict(v=10.4, b=10.0), "NGC0002"),
        (dict(v=10.8, b=11.6), dict(v=10.8, b=11.9), "NGC0002"),
        (dict(v=None, b=11.0), dict(v=10.2, b=10.9), "NGC0001"),
        (dict(v=None, b=None), dict(v=None, b=11.0), "NGC0001"),
        (dict(v=10.0, b=11.0), dict(v=10.0, b=11.0), "NGC0002"),
    ],
    ids=["brighter-by-v", "same-v-brighter-by-b", "no-v-is-fainter", "no-b-is-fainter", "all-even-lower-name"],
)
def test_where_each_holds_the_other_the_brighter_stands_then_the_lower_name(first: dict, second: dict, left_out: str) -> None:
    assert _left_out(_row("NGC0001", 0, 5.4, **first), _row("NGC0002", 1.1, 5.4, **second)) == {left_out}


def test_rows_that_share_a_name_but_neither_holds_the_other_stay_two() -> None:
    assert _left_out(_row("NGC6992", 0, 60), _row("NGC6995", 32.4, 12)) == set()


@pytest.mark.parametrize(("apart", "left_out"), [(2.99, {"NGC0002"}), (3.01, set())], ids=["just-inside", "just-outside"])
def test_a_centre_counts_as_held_within_half_the_major_axis(apart: float, left_out: set[str]) -> None:
    assert _left_out(_row("NGC0001", 0, 6.0, v=5.0), _row("NGC0002", apart, 1.0, v=4.0)) == left_out


def test_rows_at_one_place_under_different_names_or_none_stay_apart() -> None:
    assert _left_out(_row("NGC0001", 0, 10, names=["One Name"]), _row("NGC0002", 1, 10, names=["Another Name"])) == set()
    assert _left_out(_row("NGC0001", 0, 10, names=[]), _row("NGC0002", 1, 10, names=[])) == set()


def test_two_galaxies_with_their_own_pgc_numbers_both_stand() -> None:
    galaxies = (_row("NGC0001", 0, 5.4, v=10.2, ids=["PGC 000001"]), _row("NGC0002", 1.1, 5.4, ids=["PGC 000002"]))
    assert _left_out(*galaxies) == set()


@pytest.mark.parametrize(
    ("first", "second"),
    [(["PGC 000001"], []), ([], ["PGC 000002"]), (["PGC 000001"], ["PGC 000001", "UGC 1"]), (["UGC 1"], ["UGC 2"])],
    ids=["only-one-numbered", "only-the-other", "the-same-number", "no-pgc-numbers"],
)
def test_a_pair_short_of_two_own_pgc_numbers_is_one_object(first: list[str], second: list[str]) -> None:
    assert _left_out(_row("NGC0001", 0, 5.4, v=10.2, ids=first), _row("NGC0002", 1.1, 5.4, v=10.4, ids=second)) == {"NGC0002"}


def test_a_row_with_no_major_axis_holds_nothing() -> None:
    assert _left_out(_row("NGC0001", 0, None), _row("NGC0002", 0.5, None)) == set()


def test_the_predicted_sky_keeps_every_row_it_listed_and_hides_nothing_true() -> None:
    """AUDIT-D's measure (verdicts/deep-sky-one-name-one.md): the predicted sky's rows and their Caldwell objects as
    before the rule, Caldwell 61 (NGC 4039) among them; IC 4703 was never one of them (V 6.0, no Messier number, no
    Caldwell number)."""
    table, at = catalog.table_and_columns()
    before = [row for row in table["rows"]
              if row[at["type"]] not in (catalog.DUPLICATE_TYPE, catalog.NONEXISTENT_TYPE) and row[at["raDeg"]] is not None]
    listed = {row[at["name"]]: sky_reason(row) for row in before if sky_reason(row) is not None}
    assert {row[at["name"]]: sky_reason(row) for row in catalog._candidate_rows() if sky_reason(row) is not None} == listed
    assert (len(listed), sum(reason == "caldwell" for reason in listed.values())) == (226, 105)
    assert listed["NGC4039"] == "caldwell" and "IC4703" not in listed
