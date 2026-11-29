"""blind-twins-one: no science module binds a top-level name twice.

blind-sweep-one left a second copy of the blind search's catalog constants, `_blind_search_catalog` and
`_search_blind_icrs_triangles` below the composed search, and Python ran the later copy while a reader of the earlier
one (and every test written against it) read code that never ran. A name bound twice at a module's top level (a
`def`, a `class`, or a plain or annotated assignment) is that kind of dead copy: the earlier binding is replaced at
import before anything can call it.
"""
from __future__ import annotations

import ast
from collections import defaultdict
from pathlib import Path

import pytest

SCIENCE = Path(__file__).resolve().parents[2] / "services" / "science"
MODULES = sorted(SCIENCE.glob("*.py"))


def _bound_twice(source: str) -> dict[str, list[int]]:
    """Each top-level name the source binds more than once, with the lines it is bound on."""
    seen: dict[str, list[int]] = defaultdict(list)
    for node in ast.parse(source).body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            seen[node.name].append(node.lineno)
        elif isinstance(node, (ast.Assign, ast.AnnAssign)):
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            for target in targets:
                if isinstance(target, ast.Name):
                    seen[target.id].append(node.lineno)
    return {name: lines for name, lines in seen.items() if len(lines) > 1}


def test_the_science_modules_are_found() -> None:
    names = {path.name for path in MODULES}
    assert {"phone_photo_solver.py", "solver.py", "detector.py"} <= names


@pytest.mark.parametrize("path", MODULES, ids=lambda path: path.name)
def test_no_top_level_name_is_bound_twice(path: Path) -> None:
    assert _bound_twice(path.read_text(encoding="utf-8")) == {}


def test_a_second_def_a_second_class_and_a_second_constant_are_each_found() -> None:
    source = "A = 1\nB: int = 2\n\ndef f():\n    pass\n\nclass K:\n    pass\n\nA = 1\nB: int = 2\n\ndef f():\n    pass\n\nclass K:\n    pass\n"
    assert _bound_twice(source) == {"A": [1, 10], "B": [2, 11], "f": [4, 13], "K": [7, 16]}


def test_a_name_bound_once_or_inside_a_block_is_not_counted() -> None:
    source = "try:\n    import x\nexcept ImportError:\n    x = None\n\ndef f():\n    y = 1\n    y = 2\n    return y\n"
    assert _bound_twice(source) == {}
