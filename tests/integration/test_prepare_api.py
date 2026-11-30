"""field-cold-start-one (DECIDED-BY-LEAD 27 Nov 22:20): the install step makes the first start's preparation where it
can. On a fresh clone the first import of the service took 44 s at load 11 (31 s with uv's bytecode compiled, 21 s of
it scipy's native libraries loading for the first time) and 2 s after [tested, .units/field-cold-start-one]; so the
README's install runs `uv sync --compile-bytecode`, then `scripts/prepare_api.py`, which imports the service once and
starts nothing."""

from __future__ import annotations

from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "prepare_api.py"


BEFORE = "Preparing the service's Python once; on a fresh install this takes about half a minute."
AFTER = "Prepared. pnpm field now starts without this wait."


def test_the_script_imports_the_service_from_any_folder_and_says_what_it_does(tmp_path: Path) -> None:
    # A generous bound: on a fresh environment the import itself is the slow part this script exists for
    done = subprocess.run([sys.executable, str(SCRIPT)], cwd=tmp_path, capture_output=True, text=True, timeout=600)
    assert (done.returncode, done.stdout, done.stderr) == (0, f"{BEFORE}\n{AFTER}\n", ""), done
    assert list(tmp_path.iterdir()) == []


def test_the_script_says_its_first_line_before_the_wait_and_its_last_after_it() -> None:
    # The judges' path, 30 Nov: 25.5 s on a fresh clone with no word on screen, which reads as a hang. The first line
    # is printed, flushed, before the import that is the wait, and the second after it
    body = SCRIPT.read_text(encoding="utf-8").split('"""')[-1]
    before = body.index(f'print("{BEFORE}", flush=True)')
    wait = body.index("import services.api")
    after = body.index(f'print("{AFTER}", flush=True)')
    assert before < wait < after


def test_the_script_imports_the_module_uvicorn_serves() -> None:
    source = SCRIPT.read_text(encoding="utf-8")
    assert "import services.api" in source
    assert "uvicorn" not in source.split('"""')[-1] and "create_app(" not in source


def _install_lines(text: str) -> list[str]:
    start = text.index("### 2. Install and Start")
    block = text[text.index("```bash", start) + len("```bash"): text.index("```", text.index("```bash", start) + 7)]
    return [line.strip() for line in block.strip().splitlines()]


def test_the_readmes_install_compiles_the_bytecode_then_prepares_the_service_before_the_field_start() -> None:
    lines = _install_lines((ROOT / "README.md").read_text(encoding="utf-8"))
    assert "uv sync" not in lines
    assert lines.index("uv sync --compile-bytecode") < lines.index("uv run python scripts/prepare_api.py") < lines.index("pnpm field")


def test_the_field_guide_names_the_same_install() -> None:
    guide = (ROOT / "docs" / "FIELD_USE.md").read_text(encoding="utf-8")
    assert "`uv sync --compile-bytecode`" in guide and "`uv run python scripts/prepare_api.py`" in guide
    assert "`pnpm install` and `uv sync`." not in guide
