"""The atmosphere table's record is true to its bake (bruneton-record-one, DECIDED-BY-LEAD 07:33 on 29 Nov 2026).

apps/web/public/textures/bruneton_atmo_lut.png was the last file under apps/web/public with no record. Its bake,
scripts/bake_bruneton_lut_and_splats.py, is the repository's own: single scattering with hand-set colour terms, not
Bruneton and Neyret's (2008) precomputation. Its coefficients are the Earth defaults of Hillaire's 2020 demo and its
top radius is Bruneton's 2017 demo's (both read on 29 Nov 2026, .lead/kiro/reports/ASSETS/bruneton-note.md). These
tests hold the record to the bake: its two sources with their licences, each value the bake takes named in the source
it comes from, what is open said as open, the bake's own docstring claiming only what its code does, and the bake
remaking the served table.
"""

from __future__ import annotations

import ast
import hashlib
import importlib.util
import json
import re
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TEXTURES = ROOT / "apps" / "web" / "public" / "textures"
LUT = TEXTURES / "bruneton_atmo_lut.png"
BAKE = ROOT / "scripts" / "bake_bruneton_lut_and_splats.py"
HILLAIRE = "hillaire-2020-sky-atmosphere-demo"
BRUNETON = "bruneton-2017-atmosphere-demo"


def _record() -> dict:
    return json.loads((TEXTURES / "PROVENANCE.json").read_text(encoding="utf-8"))


def _entry() -> dict:
    found = [f for f in _record()["files"] if f["path"] == "bruneton_atmo_lut.png"]
    assert len(found) == 1, found
    return found[0]


def _source(source_id: str) -> dict:
    found = [s for s in _record()["sources"] if s["id"] == source_id]
    assert len(found) == 1, source_id
    return found[0]


def _bake_values() -> dict[str, object]:
    """The constants the bake's table function assigns, read with ast: numbers, and np.array([...]) lists."""
    tree = ast.parse(BAKE.read_text(encoding="utf-8"))
    fn = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == "bake_bruneton_atmo_lut")
    values: dict[str, object] = {}
    for node in ast.walk(fn):
        if not (isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name)):
            continue
        name, value = node.targets[0].id, node.value
        if isinstance(value, ast.Constant) and isinstance(value.value, float):
            values[name] = value.value
        elif isinstance(value, ast.Call) and getattr(value.func, "attr", "") == "array" and value.args:
            values[name] = ast.literal_eval(value.args[0])
        elif isinstance(value, ast.BinOp) and isinstance(value.op, ast.Div) and isinstance(value.right, ast.Constant):
            values[name] = ("divided", getattr(value.left, "id", None), value.right.value)
    return values


def _km(v: float) -> str:
    return f"{v:.6f}"


def _pixels(png: bytes) -> tuple[int, int, bytes]:
    """The RGBA bytes of a PNG the bake's own writer made: one IDAT, filter 0 on every row."""
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    i = 8
    width = height = 0
    data = b""
    while i < len(png):
        (length,) = struct.unpack(">I", png[i : i + 4])
        kind = png[i + 4 : i + 8]
        body = png[i + 8 : i + 8 + length]
        if kind == b"IHDR":
            width, height = struct.unpack(">II", body[:8])
        elif kind == b"IDAT":
            data += body
        i += 12 + length
    raw = zlib.decompress(data)
    stride = width * 4 + 1
    assert all(raw[r * stride] == 0 for r in range(height))
    return width, height, b"".join(raw[r * stride + 1 : (r + 1) * stride] for r in range(height))


def test_the_table_has_a_record_with_its_own_bytes_and_its_bake() -> None:
    entry = _entry()
    assert entry["sha256"] == hashlib.sha256(LUT.read_bytes()).hexdigest()
    assert entry["sources"] == [HILLAIRE, BRUNETON]
    producer = entry["producedBy"]
    assert producer["method"] == "script"
    assert producer["script"] == "scripts/bake_bruneton_lut_and_splats.py"
    assert producer["command"] == "uv run python scripts/bake_bruneton_lut_and_splats.py"


def test_the_record_names_hillaire_and_bruneton_with_their_licences_and_holders() -> None:
    hillaire, bruneton = _source(HILLAIRE), _source(BRUNETON)
    assert hillaire["url"] == "https://github.com/sebh/UnrealEngineSkyAtmosphere/blob/master/Application/SkyAtmosphereCommon.cpp"
    assert (hillaire["license"]["spdx"], hillaire["license"]["name"]) == ("MIT", "MIT License")
    assert "Copyright (c) 2020 Epic Games, Inc." in hillaire["license"]["conditions"]
    assert hillaire["credit"] == "Sébastien Hillaire, Epic Games, Inc."
    assert bruneton["url"] == "https://github.com/ebruneton/precomputed_atmospheric_scattering/blob/master/atmosphere/demo/demo.cc"
    assert (bruneton["license"]["spdx"], bruneton["license"]["name"]) == ("BSD-3-Clause", "BSD 3-Clause License")
    assert "Copyright (c) 2017 Eric Bruneton" in bruneton["license"]["conditions"]
    assert bruneton["credit"] == "Eric Bruneton"
    for source in (hillaire, bruneton):
        assert source["retrieved"] == "2026-11-29"
        assert "version" not in source  # no commit was read: said as open in the note, not invented here


def test_each_value_the_bake_takes_is_named_in_the_source_it_comes_from() -> None:
    v = _bake_values()
    hillaire, bruneton = _source(HILLAIRE)["note"], _source(BRUNETON)["note"]
    for value in [*v["beta_r"], *v["beta_ozone"], v["beta_m_sca"][0]]:
        assert _km(value * 1.0) in hillaire, value
    assert v["beta_m_ext"] == ("divided", "beta_m_sca", 0.90)
    assert _km(v["beta_m_sca"][0] / 0.90) in hillaire
    assert f"scale heights {v['h_rayleigh']:g} and {v['h_mie']:g} km" in hillaire
    assert f"bottom radius {v['r_earth']:g} km" in hillaire
    assert f"{v['r_atmo']:g} km" in bruneton and f"{v['r_atmo']:g} km" not in hillaire
    assert "6460 km" in hillaire  # its own top radius, which the bake does not take


def test_what_is_open_is_said_open() -> None:
    for source_id in (HILLAIRE, BRUNETON):
        assert "no commit is pinned, which is open" in _source(source_id)["note"], source_id
    note = _entry()["note"]
    g = _bake_values()["g"]
    assert f"Mie asymmetry of {g:g}" in note and "is open" in note
    assert "until a real precomputation replaces it" in note


def test_the_changes_sentence_says_single_scattering_and_hand_set_terms_not_a_precomputation() -> None:
    changes = _entry()["producedBy"]["changes"]
    for words in ("single scattering", "hand-set", "not a precomputed multiple-scattering table", "Cornette and Shanks"):
        assert words in changes, words
    constants = [n for n in ast.walk(ast.parse(BAKE.read_text(encoding="utf-8"))) if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name) and n.targets[0].id == "LUT_CHANGES"]
    assert len(constants) == 1 and ast.literal_eval(constants[0].value) == changes


def test_the_bake_claims_only_what_its_code_does() -> None:
    text = BAKE.read_text(encoding="utf-8")
    assert "High-precision" not in text
    assert not re.search(r"\bmulti-scattering\b", text, re.I)
    for sentence in re.split(r"(?<=[.;:])\s", text):
        if "Neyret" in sentence:
            assert re.search(r"\bnot\b", sentence), sentence
    doc = ast.get_docstring(ast.parse(text)) or ""
    assert "single scattering" in doc and "hand-set" in doc


def test_the_bake_remakes_the_served_table(tmp_path: Path) -> None:
    spec = importlib.util.spec_from_file_location("bake_bruneton_for_test", BAKE)
    bake = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bake)
    out = tmp_path / "lut.png"
    bake.bake_bruneton_atmo_lut(out, width=256, height=128)
    w0, h0, made = _pixels(out.read_bytes())
    w1, h1, served = _pixels(LUT.read_bytes())
    assert (w0, h0) == (w1, h1) == (256, 128)
    # Within one step of eight bits, and the same in all but one byte in a thousand: floating point may round a value
    # across a step on another platform (macOS remade it byte for byte, 29 Nov 2026), a changed recipe moves far more
    assert max(abs(a - b) for a, b in zip(made, served)) <= 1
    assert sum(a != b for a, b in zip(made, served)) <= len(served) // 1000
