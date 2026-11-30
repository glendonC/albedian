"""Imports the API's Python once, as `pnpm field` does at its start, so that the first start need not
(field-cold-start-one). On a fresh clone that first import took 44 s at load 11, 31 s with uv's bytecode compiled
(21 s of it scipy's native libraries loading for the first time, which only a first load can pay), and 2 s on every
later start [tested, 27 Nov]. It starts nothing and listens on nothing; it says what it is doing before the wait and
when it is done, since a wait with no word on screen reads as a hang (the judges' path, 30 Nov: 25.5 s on a fresh
clone with nothing printed). The README runs it once after `uv sync --compile-bytecode`.

    uv run python scripts/prepare_api.py
"""

from __future__ import annotations

from pathlib import Path
import sys

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

print("Preparing the service's Python once; on a fresh install this takes about half a minute.", flush=True)

import services.api  # noqa: E402,F401

print("Prepared. pnpm field now starts without this wait.", flush=True)
