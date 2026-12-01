"""Media routes: restoration jobs and their variants.

No route lists the files in data/uploads (discover-route-away-one): GET /api/media/discover served each one's name,
hash, capture time and place to any process on this laptop, and the app read none of it.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

router = APIRouter()


# =============================================================================================
# Restoration jobs and their variants (spec restoration-for-every-upload, design sections 9 and 11; restore-2b)
# =============================================================================================

from collections.abc import Callable, Iterable, Iterator  # noqa: E402
from contextlib import asynccontextmanager  # noqa: E402
from datetime import datetime, timezone  # noqa: E402
import hashlib  # noqa: E402
import os  # noqa: E402
import stat  # noqa: E402
from typing import BinaryIO, Optional  # noqa: E402
import zlib  # noqa: E402

import anyio  # noqa: E402
from fastapi import Body  # noqa: E402
from fastapi import Path as PathParameter  # noqa: E402
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse  # noqa: E402
from pydantic import ValidationError  # noqa: E402

from services.contracts import media as media_contract  # noqa: E402
from services.ingest.job_store import JobStore, instant, record_subject  # noqa: E402
from services.ingest.router import get_ingest_store  # noqa: E402
from services.ingest.runner import NoUpload, runner_for  # noqa: E402
from services.ingest.store import IngestStore  # noqa: E402
from services.contracts.jobs import PLAYBACK_NOT_COPYABLE  # noqa: E402
from services.media import jobs as media_jobs  # noqa: E402
from services.media import playback_jobs, png16, variants  # noqa: E402

SHA256_PATTERN = media_contract.MEDIA_PATTERNS["sha256"]
VARIANT_PATTERN = media_contract.MEDIA_ID_PATTERNS["variant"]
NO_UPLOAD = "no file with that hash is stored"
NO_VARIANT = "no variant with that id is stored for that file"
RECORD_UNREADABLE = "a stored record of that variant cannot be read"
VARIANT_RECORDS = ("variant.json", "graph.json", "attempt.json")

# Below the store's root these routes never go through a link, as the job store never does (AUDIT backend-security-b77,
# item L1): every folder on the way is checked with `lstat`, every record and file is opened with `O_NOFOLLOW` and must
# be a regular file, and a record must hold a JSON object naming its own folder or file.


class _Unreadable(ValueError):
    """A stored record that is a regular file but holds no JSON object in UTF-8."""


def _entered(store: IngestStore, sha256: str, *parts: str) -> Optional[Path]:
    """The folder `parts` below the upload's folder, every folder on the way from the store's root a folder and no
    link (`lstat`); None when one is missing or anything else."""
    folder = store.root
    for part in (*store.folder(sha256).relative_to(store.root).parts, *parts):
        folder = folder / part
        try:
            if not stat.S_ISDIR(os.lstat(folder).st_mode):
                return None
        except OSError:
            return None
    return folder


def _record(path: Path) -> dict[str, Any]:
    """A stored record: a regular file opened without following a link (FileNotFoundError for anything else) that
    holds a JSON object in UTF-8 (_Unreadable otherwise)."""
    data = _read_unlinked(path)
    try:
        record = json.loads(data.decode("utf-8"))
    except (ValueError, RecursionError):
        raise _Unreadable(path.name) from None
    if not isinstance(record, dict):
        raise _Unreadable(path.name)
    return record


def _variant_records(jobs: JobStore, store: IngestStore, sha256: str, variant_id: str,
                     names: tuple[str, ...]) -> tuple[Path, list[dict[str, Any]]]:
    """The variant's folder and its records `names`, `variant.json` first. 404 when no succeeded job names the variant
    (REQ-JOB-5.4), when a folder on the way to it is missing or a link, when a record is missing, a link or no regular
    file, and when the variant record names another variant; 500 when a record holds no JSON object."""
    if variant_id not in jobs.succeeded_variant_ids(sha256):
        raise HTTPException(status_code=404, detail=NO_VARIANT)
    folder = _entered(store, sha256, "variants", variant_id)
    if folder is None:
        raise HTTPException(status_code=404, detail=NO_VARIANT)
    try:
        records = [_record(folder / name) for name in names]
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=NO_VARIANT) from None
    except _Unreadable:
        raise HTTPException(status_code=500, detail=RECORD_UNREADABLE) from None
    if records[0].get("id") != variant_id:
        raise HTTPException(status_code=404, detail=NO_VARIANT)
    return folder, records


def _listed(paths: Iterable[tuple[str, Path]], field: str) -> list[dict[str, Any]]:
    """The records at `paths` (each with the id its folder or file names), oldest first by their UTC instant `field`.
    A record that is no regular file reached without a link, holds no JSON object, names another id or carries no
    instant in `field` is left out, so one damaged record never hides the rest (the job store's scans leave an
    unreadable record out the same way)."""
    kept = []
    for name, path in paths:
        try:
            record = _record(path)
            if record.get("id") == name:
                kept.append((_utc_sort_key(record, field), record))
        except (FileNotFoundError, _Unreadable, KeyError, TypeError, ValueError):
            continue
    return [record for _, record in sorted(kept, key=lambda pair: pair[0])]


class _OpenedFileResponse(FileResponse):
    """A FileResponse, ranges and all, that sends the file the route opened and checked and never its path again: its
    stat is the descriptor's, every read goes through the descriptor, and the server is never handed the path to send
    itself (the ASGI pathsend extension). The descriptor is closed when the answer ends, whether it was sent or not."""

    def __init__(self, path: Path, handle: BinaryIO, **kwargs: Any) -> None:
        self._handle = handle
        super().__init__(path, stat_result=os.fstat(handle.fileno()), **kwargs)

    async def __call__(self, scope, receive, send) -> None:
        extensions = {key: value for key, value in (scope.get("extensions") or {}).items()
                      if key != "http.response.pathsend"}
        try:
            await super().__call__({**scope, "extensions": extensions}, receive, send)
        finally:
            self._handle.close()

    @asynccontextmanager
    async def _open_file(self):
        yield anyio.wrap_file(self._handle)


def _utc_sort_key(record: dict[str, Any], field: str) -> tuple[datetime, str]:
    parsed = datetime.fromisoformat(record[field])
    instant = parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed.astimezone(timezone.utc)
    return instant, record["id"]


@router.post("/api/media/{sha256}/restore")
def start_restoration_job(
    body: dict[str, Any] = Body(...),
    sha256: str = PathParameter(pattern=SHA256_PATTERN),
    store: IngestStore = Depends(get_ingest_store),
) -> JSONResponse:
    """Start, join or return a display copy or restoration job of a stored upload: 202 with a new job, 200 with the
    active job it joined or the current succeeded one; poll it at GET /api/ingest/jobs/{job_id}."""
    try:
        media_contract.RestoreRequest.model_validate(body)
    except ValidationError:
        raise HTTPException(status_code=422, detail="the request is not a restore request the contract takes") from None
    record = store.read_record(sha256)
    if record is None:
        raise HTTPException(status_code=404, detail=NO_UPLOAD)
    try:
        job, created = runner_for(store).start(sha256, body["kind"], body)
    except NoUpload:
        raise HTTPException(status_code=404, detail=NO_UPLOAD) from None
    return JSONResponse(job, status_code=202 if created else 200)


@router.get("/api/media/{sha256}/variants")
def list_variants(
    sha256: str = PathParameter(pattern=SHA256_PATTERN), store: IngestStore = Depends(get_ingest_store)
) -> dict[str, Any]:
    """An upload's stored variants and every finished attempt, oldest first; there is no listing across uploads."""
    # Only what is reached without a link and reads as a record of its own is listed (_listed). Kept out of the
    # docstring, which is the route's published description (tests/fixtures/api_surface.json)
    if store.read_record(sha256) is None:
        raise HTTPException(status_code=404, detail=NO_UPLOAD)
    named = []
    for vid in sorted(JobStore(store).succeeded_variant_ids(sha256)):
        folder = _entered(store, sha256, "variants", vid)
        if folder is not None:
            named.append((vid, folder / "variant.json"))
    folders = {vid: path.parent for vid, path in named}
    # Each served with its playback copy composed from the record beside it, when the contract takes it
    stored = [_served_variant(folders[record["id"]], record) for record in _listed(named, "createdAtUTC")]
    folder = _entered(store, sha256, "attempts")
    attempts = [] if folder is None else _listed(
        ((path.stem, path) for path in sorted(folder.glob("att_*.json"))), "finishedAtUTC")
    answer: dict[str, Any] = {"variants": stored, "attempts": attempts}
    standing = _standing_refusal(store, sha256, attempts)
    if standing is not None:
        answer["standingRefusal"] = standing
    return answer


# What Restore sends (apiClient.ts startRestoration), so its refusal is the one Restore would make again
PLAIN_RESTORATION = {"kind": "restoration"}

# refused-on-visit-two (LEAD ANSWER to EXPORT 12:56 on 1 Dec, RESTORE-CLIP's walk B1): the restore's measured refusals
# (review rows C20 and C36, the photo's and the clip's form), which end a job failed with their own sentence and a kept
# failed attempt: the contract's failure sentences that say "so it was not restored.", as the web reads them
# (restoration.ts preRestorationRefusalsOf)
MEASURED_REFUSALS = frozenset(s for s in media_contract.FAILURE_SENTENCES if s.endswith(", so it was not restored."))


def _standing_refusal(store: IngestStore, sha256: str, attempts: list[dict[str, Any]]) -> Optional[dict[str, Any]]:
    """refused-on-visit-one (the lead's ruling (a) at 08:45 on 1 Dec): the contract's StandingRefusal naming the attempt
    of the upload's newest restoration of the plain request, by the runner's own order, when that job ended rejected,
    the restore's producer made it at its current revision (the runner's rule for a current answer) and its attempt is
    listed refused; None otherwise, so Restore runs as today. A newer job of any other ending, or one still at work,
    leaves no refusal standing. refused-on-visit-two: a job that ended failed with one of the measured refusals stands
    alike, naming its own kept failed attempt with that sentence (the runner's failed ending names none)."""
    subject = media_jobs.RESTORATION_KIND.subject(sha256, PLAIN_RESTORATION)
    plain = [r for r in JobStore(store).jobs_of(sha256) if r.get("kind") == "restoration" and record_subject(r) == subject]
    newest = max(plain, key=lambda r: (instant(r["createdAtUTC"]), len(r["id"]), r["id"]), default=None)
    if newest is None or not media_jobs.RESTORATION_KIND.producer.made(newest):
        return None
    if newest.get("state") == "rejected":
        attempt_id = newest.get("attemptId")
        if not any(a.get("id") == attempt_id and a.get("status") == "rejected" for a in attempts):
            return None
    elif newest.get("state") == "failed" and newest.get("error") in MEASURED_REFUSALS:
        attempt_id = next((a.get("id") for a in attempts
                           if a.get("jobId") == newest["id"] and a.get("status") == "failed"
                           and a.get("failureReason") == newest["error"]
                           and ("attemptId" not in newest or a.get("id") == newest["attemptId"])), None)
        if attempt_id is None:
            return None
    else:
        return None
    return media_contract.StandingRefusal.model_validate({"attemptId": attempt_id}).model_dump(by_alias=True)


@router.get("/api/media/{sha256}/variants/{variant_id}")
def get_variant(
    sha256: str = PathParameter(pattern=SHA256_PATTERN),
    variant_id: str = PathParameter(pattern=VARIANT_PATTERN),
    store: IngestStore = Depends(get_ingest_store),
) -> dict[str, Any]:
    """A stored variant's three records: the variant, the graph that made it and the attempt that passed its gate."""
    folder, (variant, graph, attempt) = _variant_records(JobStore(store), store, sha256, variant_id, VARIANT_RECORDS)
    return {"variant": _served_variant(folder, variant), "graph": graph, "attempt": attempt}


@router.get("/api/media/{sha256}/variants/{variant_id}/file", response_class=FileResponse)
def get_variant_file(
    sha256: str = PathParameter(pattern=SHA256_PATTERN),
    variant_id: str = PathParameter(pattern=VARIANT_PATTERN),
    store: IngestStore = Depends(get_ingest_store),
) -> FileResponse:
    """The stored variant's bytes, served as the original is: cached privately, never sniffed, shown inline."""
    # The file is opened once, without following a link, and that descriptor is what is sent (_OpenedFileResponse)
    folder, (variant,) = _variant_records(JobStore(store), store, sha256, variant_id, ("variant.json",))
    mime = variant.get("mimeType")
    # A record naming no type the store keeps a file for names no file: it is not a variant record the route can read
    if not isinstance(mime, str) or mime not in variants.VARIANT_FILES:
        raise HTTPException(status_code=500, detail=RECORD_UNREADABLE)
    path = folder / variants.variant_file_name(mime)
    try:
        fd = _open_unlinked(path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=NO_VARIANT) from None
    return _OpenedFileResponse(
        path,
        os.fdopen(fd, "rb"),
        media_type=mime,
        headers={
            "Cache-Control": "private, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
        },
    )


# A restored clip's playback copy (clip-display-copy, DECIDED-BY-LEAD 21:57, 22:05 and 22:24 on 24 Nov): H.264 High,
# which every browser the app meets draws, stored beside the lossless file as `playback.mp4`, its record beside the
# variant's as `playback.json` (a stored record is never rewritten). The variant served carries `playbackCopy` composed
# from that record at read time, and only when the composed record passes the contract; the export and its manifest
# never name the copy, and the lossless file stays the variant's own file, its download and its evidence.
PLAYBACK_FILE = variants.PLAYBACK_FILE_NAME
PLAYBACK_RECORD = variants.PLAYBACK_RECORD_NAME
NO_PLAYBACK = "that variant has no playback copy"
# The copy's hash, taken once per file: by its device, inode, size and modification time, so another file at the
# name, or the same file changed, is hashed again. The files are written once, 0400, and never rewritten.
_PLAYBACK_HASHED: dict[tuple[int, int, int, int], str] = {}
_PLAYBACK_HASHED_MAX = 256


def _playback_copy(folder: Path, variant: dict[str, Any]) -> Optional[dict[str, Any]]:
    """The variant's playback copy record as served, or None: none recorded, a record not read without a link or a
    FIFO, no JSON object, or one the contract refuses on this variant (a restored clip only, its own route, past its
    gate)."""
    try:
        copy = _record(folder / PLAYBACK_RECORD)
        media_contract.MediaVariant.model_validate({**variant, "playbackCopy": copy})
    except (FileNotFoundError, _Unreadable, ValidationError):
        return None
    return copy


def _served_variant(folder: Path, variant: dict[str, Any]) -> dict[str, Any]:
    copy = _playback_copy(folder, variant)
    return variant if copy is None else {**variant, "playbackCopy": copy}


def _file_digest(handle: BinaryIO) -> str:
    """The SHA-256 of an open file, read from its start; the handle is left at its start."""
    digest = hashlib.sha256()
    handle.seek(0)
    for block in iter(lambda: handle.read(READ_BLOCK), b""):
        digest.update(block)
    handle.seek(0)
    return digest.hexdigest()


HAS_PLAYBACK = "that variant has a playback copy"


# The copy made at first need for a restored clip stored before restore revision 16 (playback-firstneed,
# DECIDED-BY-LEAD 04:47 on 25 Nov, REQ-JOB-10): a clip the job cannot copy at all never gets a job
@router.post("/api/media/{sha256}/variants/{variant_id}/playback")
def start_variant_playback(
    sha256: str = PathParameter(pattern=SHA256_PATTERN),
    variant_id: str = PathParameter(pattern=VARIANT_PATTERN),
    store: IngestStore = Depends(get_ingest_store),
) -> JSONResponse:
    """Start, join or return the job that makes a stored restored clip's playback copy: 202 with a new job, 200 with
    the active job it joined or a stored refusal of its gate; 409 when the copy exists, 422 when the clip cannot be
    copied; poll it at GET /api/ingest/jobs/{job_id}."""
    folder, (variant,) = _variant_records(JobStore(store), store, sha256, variant_id, ("variant.json",))
    try:
        _, stored = playback_jobs.stored_clip(folder)
    except (OSError, ValueError):
        raise HTTPException(status_code=404, detail=NO_PLAYBACK) from None
    if _playback_copy(folder, variant) is not None:
        raise HTTPException(status_code=409, detail=HAS_PLAYBACK)
    if not playback_jobs.copyable(stored):
        raise HTTPException(status_code=422, detail=PLAYBACK_NOT_COPYABLE)
    try:
        job, created = runner_for(store).start(sha256, "playback_copy", {"kind": "playback_copy", "variantId": variant_id})
    except NoUpload:
        raise HTTPException(status_code=404, detail=NO_UPLOAD) from None
    return JSONResponse(job, status_code=202 if created else 200)


@router.get("/api/media/{sha256}/variants/{variant_id}/playback", response_class=FileResponse)
def get_variant_playback(
    sha256: str = PathParameter(pattern=SHA256_PATTERN),
    variant_id: str = PathParameter(pattern=VARIANT_PATTERN),
    store: IngestStore = Depends(get_ingest_store),
) -> FileResponse:
    """A restored clip's playback copy, H.264 High, served as the variant's own file is: cached privately, never
    sniffed, shown inline. 404 when the variant has none; the variant's file stays the lossless restoration."""
    folder, (variant,) = _variant_records(JobStore(store), store, sha256, variant_id, ("variant.json",))
    copy = _playback_copy(folder, variant)
    if copy is None:
        raise HTTPException(status_code=404, detail=NO_PLAYBACK)
    path = folder / PLAYBACK_FILE
    try:
        fd = _open_unlinked(path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=NO_PLAYBACK) from None
    handle = os.fdopen(fd, "rb")
    # The file is the one its record names: its size every time, its hash once per file (_PLAYBACK_HASHED)
    facts = os.fstat(handle.fileno())
    key = (facts.st_dev, facts.st_ino, facts.st_size, facts.st_mtime_ns)
    hashed = _PLAYBACK_HASHED.get(key)
    if facts.st_size != copy["byteSize"] or (hashed if hashed is not None else _file_digest(handle)) != copy["sha256"]:
        handle.close()
        raise HTTPException(status_code=404, detail=NO_PLAYBACK)
    if key not in _PLAYBACK_HASHED:
        if len(_PLAYBACK_HASHED) >= _PLAYBACK_HASHED_MAX:
            _PLAYBACK_HASHED.pop(next(iter(_PLAYBACK_HASHED)))
        _PLAYBACK_HASHED[key] = copy["sha256"]
    return _OpenedFileResponse(
        path,
        handle,
        media_type="video/mp4",
        headers={
            "Cache-Control": "private, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
        },
    )


# =============================================================================================
# The export and its manifest (design section 12; REQ-RST-9; review row D22; restore-8)
# =============================================================================================

# Built on request from the stored records and the solution id named at that moment, so never kept by a cache
EXPORT_HEADERS = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
RECORDS_REFUSED = "the stored records do not make a manifest the contract takes"
FILE_CHANGED = "the stored file does not match its record"
READ_BLOCK = 1 << 20


def _export_records(store: IngestStore, sha256: str,
                    variant_id: str) -> tuple[Path, dict[str, Any], Callable[[Optional[dict[str, Any]]], dict[str, Any]]]:
    """The variant's folder, its variant record and its manifest's maker, which takes the exported file a turned still's
    export names (None for any other) and answers 500 when the contract refuses the manifest. 404 and 500 as
    _variant_records answers them, and 404 when its attempt is not `ready`: a rejected or failed attempt has nothing to
    export (REQ-JOB-5.4, REQ-RST-9.6). The manifest of a variant exported byte for byte is made here, before its file is
    read, as before export-upright-one."""
    jobs = JobStore(store)
    folder, (variant, graph, attempt) = _variant_records(jobs, store, sha256, variant_id, VARIANT_RECORDS)
    if attempt.get("status") != "ready":
        raise HTTPException(status_code=404, detail=NO_VARIANT)
    # Every type the contract serves has an export row; a record naming another, or naming none (not a string), is not
    # a record the manifest takes
    mime = variant.get("mimeType")
    if not isinstance(mime, str) or mime not in variants.EXPORT_EXTENSIONS:
        raise HTTPException(status_code=500, detail=RECORDS_REFUSED)
    solution_id = jobs.newest_solution_id(sha256)

    def manifest(exported: Optional[dict[str, Any]]) -> dict[str, Any]:
        try:
            return variants.export_manifest(variant, graph, attempt, solution_id, exported)
        except ValidationError:
            raise HTTPException(status_code=500, detail=RECORDS_REFUSED) from None

    if variants.export_orientation_chunk(variant) is None:
        manifest(None)
    return folder, variant, manifest


def _export_pieces(handle: Any, chunk: Optional[bytes]) -> Iterator[tuple[bytes, bool]]:
    """What the export holds, read from the file's start in pieces, each with whether it is the added chunk: the stored
    file's bytes, and for a turned still (`chunk` given) its orientation chunk right after the IHDR (export-upright-one).
    ValueError when a file given a chunk does not begin with the signature and an IHDR of 13 bytes."""
    handle.seek(0)
    first = handle.read(max(READ_BLOCK, variants.PNG_IHDR_END))
    if chunk is not None:
        if first[:len(png16.SIGNATURE)] != png16.SIGNATURE or first[8:16] != b"\x00\x00\x00\x0dIHDR" or len(first) < variants.PNG_IHDR_END:
            raise ValueError("not a PNG whose IHDR comes first")
        yield first[:variants.PNG_IHDR_END], False
        yield chunk, True
        first = first[variants.PNG_IHDR_END:]
    if first:
        yield first, False
    for block in iter(lambda: handle.read(READ_BLOCK), b""):
        yield block, False


def _measured(handle: Any, chunk: Optional[bytes]) -> tuple[str, str, int, int]:
    """In one read: the stored file's SHA-256, and the export's own SHA-256, CRC-32 and size. 500 as a changed file when
    a turned still's file is not a PNG whose IHDR comes first."""
    stored, exported, crc, size = hashlib.sha256(), hashlib.sha256(), 0, 0
    try:
        for piece, added in _export_pieces(handle, chunk):
            if not added:
                stored.update(piece)
            exported.update(piece)
            crc, size = zlib.crc32(piece, crc), size + len(piece)
    except ValueError:
        raise HTTPException(status_code=500, detail=FILE_CHANGED) from None
    return stored.hexdigest(), exported.hexdigest(), crc & 0xFFFFFFFF, size


def _open_unlinked(path: Path) -> int:
    """A descriptor of a regular file, never opened through a link, and opened without waiting (a FIFO named like a
    record would otherwise hold the request open). FileNotFoundError for a link or anything else."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError as error:
        raise FileNotFoundError(path.name) from error
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise FileNotFoundError(path.name)
    return fd


def _read_unlinked(path: Path) -> bytes:
    with os.fdopen(_open_unlinked(path), "rb") as handle:
        return handle.read()


# Gap seven (DECIDED-BY-LEAD 13:09 on 24 Nov, beside D22): a person's download is named in plain words, never by an
# internal id, and carries no time, place or original name; the browser numbers a second download by itself. The
# manifest inside keeps its ids
EXPORT_TITLES = {"image": "Albedian restored photo", "video": "Albedian restored clip"}
# Every entry carries the zip format's first date (DECIDED-BY-LEAD 18:04 on 24 Nov), not the restoration's time, so the
# files unpacked from a download do not tell when the restoration was made; the same stored state still exports the
# same bytes
EXPORT_ENTRY_DATE = (1980, 1, 1, 0, 0, 0)


def _export_title(variant: dict[str, Any]) -> str:
    return EXPORT_TITLES[variant["mimeType"].split("/", 1)[0]]


def _export_name(variant: dict[str, Any]) -> str:
    return f"{_export_title(variant)}.{variants.EXPORT_EXTENSIONS[variant['mimeType']]}"


@router.get("/api/media/{sha256}/variants/{variant_id}/export", response_class=StreamingResponse)
def get_variant_export(
    sha256: str = PathParameter(pattern=SHA256_PATTERN),
    variant_id: str = PathParameter(pattern=VARIANT_PATTERN),
    store: IngestStore = Depends(get_ingest_store),
) -> StreamingResponse:
    """A ready variant to take away (REQ-RST-9.1, review row D22): one zip stored without compression, an attachment
    named `Albedian restored photo.zip`, holding `Albedian restored photo.png`, the stored file byte for byte, and
    `Albedian restored photo.png.json`, its manifest; a clip's is `Albedian restored clip.zip`. A still whose record
    names a turn or a mirror is exported with one orientation chunk after its IHDR, which its manifest names
    (export-upright-one). The file is read once to check it hashes to its record before a byte is sent, and again as
    it is sent."""
    folder, variant, manifest = _export_records(store, sha256, variant_id)
    name = _export_name(variant)
    try:
        # The variant's own file: a still's PNG, or a clip's `.mov` or `.mp4` as restore-7 stored it, exported as
        # `Albedian restored clip.mov` or `.mp4` beside its `.mov.json` or `.mp4.json` (EXPORT_EXTENSIONS)
        fd = _open_unlinked(folder / variants.variant_file_name(variant["mimeType"]))
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=NO_VARIANT) from None
    handle = os.fdopen(fd, "rb")
    chunk = variants.export_orientation_chunk(variant)
    try:
        stored_sha, exported_sha, crc, size = _measured(handle, chunk)
        if stored_sha != variant["sha256"]:
            raise HTTPException(status_code=500, detail=FILE_CHANGED)
        sidecar = variants.manifest_bytes(manifest(variants.exported_file(variant, exported_sha, size)))
    except BaseException:
        handle.close()
        raise

    def file_blocks():
        return (piece for piece, _ in _export_pieces(handle, chunk))

    entries = [
        variants.ZipEntry(name, size, crc, file_blocks),
        variants.ZipEntry(f"{name}.json", len(sidecar), zlib.crc32(sidecar) & 0xFFFFFFFF, lambda: iter((sidecar,))),
    ]
    length = variants.stored_zip_size(entries)
    body = variants.stored_zip(entries, EXPORT_ENTRY_DATE)

    def stream():
        try:
            yield from body
        finally:
            handle.close()

    return StreamingResponse(stream(), media_type="application/zip", headers={
        **EXPORT_HEADERS, "Content-Length": str(length),
        "Content-Disposition": f'attachment; filename="{_export_title(variant)}.zip"',
    })


@router.get("/api/media/{sha256}/variants/{variant_id}/manifest")
def get_variant_manifest(
    sha256: str = PathParameter(pattern=SHA256_PATTERN),
    variant_id: str = PathParameter(pattern=VARIANT_PATTERN),
    store: IngestStore = Depends(get_ingest_store),
) -> Response:
    """A ready variant's manifest alone (REQ-RST-9.2), the export's own sidecar, as an attachment named
    `Albedian restored photo.png.json` (a clip's `Albedian restored clip.mov.json` or `.mp4.json`). For a turned still
    it names the exported file as the export does, so its file is read and checked against its record first."""
    folder, variant, manifest = _export_records(store, sha256, variant_id)
    chunk = variants.export_orientation_chunk(variant)
    exported = None
    if chunk is not None:
        try:
            fd = _open_unlinked(folder / variants.variant_file_name(variant["mimeType"]))
        except FileNotFoundError:
            raise HTTPException(status_code=404, detail=NO_VARIANT) from None
        with os.fdopen(fd, "rb") as handle:
            stored_sha, exported_sha, _, size = _measured(handle, chunk)
        if stored_sha != variant["sha256"]:
            raise HTTPException(status_code=500, detail=FILE_CHANGED)
        exported = variants.exported_file(variant, exported_sha, size)
    return Response(variants.manifest_bytes(manifest(exported)), media_type="application/json", headers={
        **EXPORT_HEADERS, "Content-Disposition": f'attachment; filename="{_export_name(variant)}.json"',
    })
