"""first-use-sample-one's setup step (scripts/make_samples.py, DECIDED-BY-LEAD 25 Nov 03:43): for each sample night,
the photo comes only from its own recorded source and is used only when its bytes are the recorded ones; the app's own
solve of it is written whole into the cache with its SHA-256 beside it, made once and kept; nothing is written
anywhere else. The solve itself is stood in for here (the real one runs in the setup, through the upload path); a
temporary root stands for the repository."""

from __future__ import annotations

import hashlib
import importlib.util
import json
from pathlib import Path
from typing import Any

import pytest

from services.contracts.samples import load_samples

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("make_samples", ROOT / "scripts" / "make_samples.py")
assert spec is not None and spec.loader is not None
make_samples = importlib.util.module_from_spec(spec)
spec.loader.exec_module(make_samples)

PHOTO = b"\xff\xd8 a stand-in photo \xff\xd9"
_SHA = hashlib.sha256(PHOTO).hexdigest()
# A stand-in solve the contract takes, named for the stand-in photo: a kept solve is one the route would serve
SOLUTION = {**json.loads((ROOT / "tests" / "fixtures" / "python_contract_solutions.json").read_text(encoding="utf-8"))["plate_calibrated"],
            "sourceSha256": _SHA, "sourceAssetId": f"src_{_SHA[:16]}"}


@pytest.fixture
def root(tmp_path: Path) -> Path:
    (tmp_path / "data").mkdir()
    record = json.loads((ROOT / "data" / "samples.json").read_text(encoding="utf-8"))
    record["samples"][0]["photo"]["sha256"] = hashlib.sha256(PHOTO).hexdigest()
    record["samples"][0]["photo"]["bytes"] = len(PHOTO)
    (tmp_path / "data" / "samples.json").write_text(json.dumps(record), encoding="utf-8")
    return tmp_path


def _night(root: Path) -> Any:
    return load_samples(root / "data" / "samples.json")[0]


def _fetcher(body: bytes, calls: list[str]):
    def fetch(night: Any, root: Path) -> None:
        calls.append(night.photo.download_path)
        path = root / night.photo.download_path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
    return fetch


def test_it_fetches_the_photo_solves_it_and_keeps_the_solve_with_its_hash(root: Path) -> None:
    fetched: list[str] = []
    solved: list[bytes] = []
    night = _night(root)
    said = make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, fetched), solve=lambda photo: solved.append(photo.read_bytes()) or (SOLUTION, make_samples.current_producer()))
    assert said == "made"
    assert fetched == [night.photo.download_path] and solved == [PHOTO]
    solution_path, sha256_path, _ = make_samples.kept_paths(night)
    text = (root / solution_path).read_bytes()
    assert json.loads(text) == SOLUTION
    assert (root / sha256_path).read_text(encoding="utf-8").strip() == hashlib.sha256(text).hexdigest()
    # Made once: a second run finds it whole and does nothing
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, fetched), solve=lambda photo: pytest.fail("solved twice")) == "kept"
    assert fetched == [night.photo.download_path]


def test_a_photo_that_is_not_the_recorded_one_is_never_solved(root: Path) -> None:
    night = _night(root)
    with pytest.raises(make_samples.SampleNotReady):
        make_samples.make_ready(night, root, fetch=_fetcher(PHOTO + b"changed", []), solve=lambda photo: pytest.fail("solved a wrong photo"))
    assert not (root / night.solution.path).exists()
    assert not (root / make_samples.kept_paths(night)[0]).exists()


def test_a_kept_solve_whose_hash_fails_is_made_again(root: Path) -> None:
    night = _night(root)
    make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: (SOLUTION, make_samples.current_producer()))
    (root / make_samples.kept_paths(night)[0]).write_text("{}", encoding="utf-8")
    again: list[bool] = []
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: again.append(True) or (SOLUTION, make_samples.current_producer())) == "made"
    assert again == [True]


def test_nothing_is_written_outside_the_cache(root: Path) -> None:
    night = _night(root)
    make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: (SOLUTION, make_samples.current_producer()))
    written = sorted(str(p.relative_to(root)) for p in root.rglob("*") if p.is_file())
    assert all(p == "data/samples.json" or p.startswith(".cache/") for p in written), written
    assert not (root / "data" / "uploads").exists()


def test_a_kept_solve_from_another_solve_revision_is_made_again(root: Path) -> None:
    # AUDIT's note on first-use-sample-one: the sample shows the solve an upload would get now, so a solve kept from
    # another revision of the solve chain is made again; one from this revision is kept
    night = _night(root)
    current = make_samples.current_producer()
    made_by = {"name": current["name"], "revision": current["revision"]}
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: (SOLUTION, made_by)) == "made"
    kept = root / make_samples.producer_path(night)
    assert json.loads(kept.read_text(encoding="utf-8")) == made_by
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: pytest.fail("made again")) == "kept"
    kept.write_text(json.dumps({**made_by, "revision": current["revision"] - 1}), encoding="utf-8")
    again: list[bool] = []
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: again.append(True) or (SOLUTION, made_by)) == "made"
    assert again == [True]


def test_a_kept_solve_with_no_producer_beside_it_is_made_again(root: Path) -> None:
    night = _night(root)
    make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: (SOLUTION, make_samples.current_producer()))
    (root / make_samples.producer_path(night)).unlink()
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: (SOLUTION, make_samples.current_producer())) == "made"



@pytest.mark.parametrize("before", ["made_by_another_revision", "altered_under_this_revision"])
def test_while_a_stale_solve_is_made_again_it_is_never_served(root: Path, monkeypatch: pytest.MonkeyPatch, before: str) -> None:
    """AUDIT's proposal: the maker removes the old producer before it solves and writes the new one last, so during a
    remake the route answers not on this machine yet, never the stale solve, never a 409 for an altered one and never
    a half-recorded new one (asked again the moment the new solution is put in place, before its hash is written)."""
    from fastapi.testclient import TestClient

    from services.api import create_app
    from services.samples import make as maker_module
    from services.samples import router as samples_router

    night = _night(root)
    current = make_samples.current_producer()
    make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: (SOLUTION, current))
    if before == "made_by_another_revision":
        (root / make_samples.producer_path(night)).write_text(json.dumps({**current, "revision": current["revision"] - 1}), encoding="utf-8")
    else:
        (root / make_samples.kept_paths(night)[0]).write_text("{}", encoding="utf-8")
    app = create_app()
    app.dependency_overrides[samples_router.get_samples_root] = lambda: root
    client = TestClient(app, base_url="http://127.0.0.1:8000")
    route = f"/api/samples/{night.id}/solution"
    assert client.get(route).status_code == (404 if before == "made_by_another_revision" else 409)
    during: list[int] = []
    real_replace = maker_module.os.replace

    def replace(source: Any, target: Any) -> None:
        real_replace(source, target)
        during.append(client.get(route).status_code)

    def solve(photo: Path) -> Any:
        during.append(client.get(route).status_code)
        return SOLUTION, current

    monkeypatch.setattr(maker_module.os, "replace", replace)
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=solve) == "made"
    assert during == [404, 404]
    assert client.get(route).status_code == 200


def test_the_producer_is_written_last(root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    night = _night(root)
    current = make_samples.current_producer()
    seen: list[str] = []
    from services.samples import make as maker_module

    real_replace, real_write = maker_module.os.replace, Path.write_text

    def replace(source: Any, target: Any) -> None:
        seen.append(Path(target).name)
        real_replace(source, target)

    def write_text(self: Path, *args: Any, **kwargs: Any) -> int:
        seen.append(self.name)
        return real_write(self, *args, **kwargs)

    monkeypatch.setattr(maker_module.os, "replace", replace)
    monkeypatch.setattr(Path, "write_text", write_text)
    make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: (SOLUTION, current))
    assert seen[-1] == Path(make_samples.producer_path(night)).name, seen
    assert seen.index(Path(night.solution.path).name) < seen.index(Path(night.solution.sha256_path).name) < len(seen) - 1, seen
    assert all(Path(p).parent.name == f"revision-{current['revision']}" for p in make_samples.kept_paths(night))


# sample-kept-per-revision-one (DECIDED-BY-LEAD 29 Nov 07:03): every worktree's .cache is a link to the main checkout's
# one .cache, so a single kept solve was written by every tree at its own solve revision, and a tree at revision 35 put
# its solve under a server at 36 (UIUX, 29 Nov 05:08). Each revision now keeps its own, in a folder named for it beside
# the record's two paths, under their names; a make reads and writes only its own revision's and deletes no other.
def _files(root: Path) -> dict[str, bytes]:
    return {str(p.relative_to(root)): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}


def test_each_revision_keeps_its_own_solve_in_a_folder_named_for_it_beside_the_records_paths(root: Path) -> None:
    night = _night(root)
    current = make_samples.current_producer()
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: (SOLUTION, current)) == "made"
    folder = Path(night.solution.path).parent / f"revision-{current['revision']}"
    assert make_samples.kept_paths(night) == (str(folder / "solution.json"), str(folder / "solution.sha256"),
                                              str(folder / "solution.producer.json"))
    assert make_samples.producer_path(night) == str(folder / "solution.producer.json")
    assert sorted(p.name for p in (root / folder).iterdir()) == ["solution.json", "solution.producer.json", "solution.sha256"]
    text = (root / folder / "solution.json").read_bytes()
    assert json.loads(text) == SOLUTION
    assert (root / folder / "solution.sha256").read_text(encoding="utf-8").strip() == hashlib.sha256(text).hexdigest()
    assert json.loads((root / folder / "solution.producer.json").read_text(encoding="utf-8")) == current
    # Nothing at the record's own two paths, which now name the files each revision's folder holds
    assert not (root / night.solution.path).exists() and not (root / night.solution.sha256_path).exists()
    assert make_samples.kept_solve(night, root) == SOLUTION


def test_a_make_at_one_revision_never_reads_changes_or_deletes_another_revisions_solve(
        root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from services.samples import make as maker_module

    night = _night(root)
    current = make_samples.current_producer()
    older = {**current, "revision": current["revision"] - 1}
    # Another tree, one revision behind, made its own first; and the one kept solve of before, at the record's paths
    monkeypatch.setattr(maker_module, "current_producer", lambda: dict(older))
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: (SOLUTION, older)) == "made"
    flat = (json.dumps(SOLUTION) + "\n").encode("utf-8")
    (root / night.solution.path).write_bytes(flat)
    (root / night.solution.sha256_path).write_text(hashlib.sha256(flat).hexdigest() + "\n", encoding="utf-8")
    (root / Path(night.solution.path).with_suffix(".producer.json")).write_text(json.dumps(current) + "\n", encoding="utf-8")
    before = _files(root)
    monkeypatch.setattr(maker_module, "current_producer", lambda: dict(current))
    # This revision finds no solve of its own: neither the older revision's nor the flat one, made by this revision or not
    assert make_samples.kept_solve(night, root) is None
    made: list[bool] = []
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: made.append(True) or (SOLUTION, current)) == "made"
    assert made == [True]
    after = _files(root)
    assert {k: v for k, v in after.items() if k in before} == before
    assert sorted(set(after) - set(before)) == sorted(make_samples.kept_paths(night))
    # Both trees keep their pill: each reads its own
    assert make_samples.kept_solve(night, root) == SOLUTION
    monkeypatch.setattr(maker_module, "current_producer", lambda: dict(older))
    assert make_samples.kept_solve(night, root) == SOLUTION
    assert make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: pytest.fail("made again")) == "kept"
    assert _files(root) == after


def test_a_revision_folder_that_is_a_link_is_not_kept(root: Path, tmp_path_factory: pytest.TempPathFactory) -> None:
    night = _night(root)
    current = make_samples.current_producer()
    make_samples.make_ready(night, root, fetch=_fetcher(PHOTO, []), solve=lambda photo: (SOLUTION, current))
    folder = root / Path(make_samples.kept_paths(night)[0]).parent
    elsewhere = tmp_path_factory.mktemp("elsewhere") / folder.name
    folder.rename(elsewhere)
    folder.symlink_to(elsewhere, target_is_directory=True)
    assert make_samples.kept_solve(night, root) is None
