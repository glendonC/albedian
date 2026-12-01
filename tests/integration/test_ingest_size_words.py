"""answers-true-plain-one (LEAD ANSWER 03:13 on 1 Dec): the upload's refusal of a file too large says the limit as a
person reads a file's size, in millions of bytes as the web writes every file's (C28), not as a count of bytes: a still
over 256 MiB is "larger than the 268.4 MB limit for a still". The figure is rounded down, so the sentence stays true of
every file it refuses."""

from __future__ import annotations

from decimal import Decimal

from hypothesis import given, strategies as st
import pytest

from services.ingest import store
from services.ingest.store_types import DEFAULT_MAX_BYTES, DEFAULT_MAX_STILL_BYTES


def test_the_default_limits_read_as_a_person_reads_a_files_size() -> None:
    assert store._too_large(DEFAULT_MAX_STILL_BYTES, "still").reason == "larger than the 268.4 MB limit for a still"
    assert store._too_large(DEFAULT_MAX_BYTES, "clip").reason == "larger than the 2147.4 MB limit for a clip"
    assert store._too_large(DEFAULT_MAX_BYTES, None).reason == "larger than the 2147.4 MB limit"
    for limit in (DEFAULT_MAX_STILL_BYTES, DEFAULT_MAX_BYTES):
        assert str(limit) not in store._too_large(limit, "still").reason


@pytest.mark.parametrize(
    ("size", "said"),
    [(0, "0 MB"), (1, "0.000001 MB"), (512, "0.0005 MB"), (1000, "0.001 MB"), (40_000, "0.04 MB"),
     (99_999, "0.09 MB"), (100_000, "0.1 MB"), (1_048_576, "1.0 MB"), (2_382_523, "2.3 MB"),
     (268_435_456, "268.4 MB"), (2_147_483_648, "2147.4 MB")],
)
def test_the_size_is_written_the_webs_form_rounded_down(size: int, said: str) -> None:
    assert store._megabytes_at_most(size) == said


@given(st.integers(min_value=1, max_value=10**13))
def test_the_figure_said_is_never_above_the_limit_and_within_one_step_of_it(size: int) -> None:
    said = store._megabytes_at_most(size)
    assert said.endswith(" MB")
    figure = Decimal(said[:-3])
    step = Decimal("0.1") if size >= 100_000 else Decimal(1).scaleb(figure.as_tuple().exponent)
    assert figure * 1_000_000 <= size < (figure + step) * 1_000_000
