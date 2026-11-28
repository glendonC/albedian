"""Imports the API's Python once, as `pnpm field` does at its start, so that the first start need not
(field-cold-start-one). On a fresh clone that first import took 44 s at load 11, 31 s with uv's bytecode compiled
(21 s of it scipy's native libraries loading for the first time, which only a first load can pay), and 2 s on every
later start [tested, 27 Nov]. It starts nothing, listens on nothing and prints nothing; the README runs it once after
`uv sync --compile-bytecode`.

    uv run python scripts/prepare_api.py
"""

from __future__ import annotations

from pathlib import Path
import sys

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import services.api  # noqa: E402,F401
