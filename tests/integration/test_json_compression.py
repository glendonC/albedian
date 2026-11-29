"""The API's JSON answers, sent compressed when the request asks (json-compress-one, DECIDED-BY-LEAD 04:49 on 28 Nov).

A first-time person's first press on a phone, Try a sample night, waited for the sample's kept solve, 11.9 MB sent as it
is: 22.6 s on fast 4G, 2 min on slow 4G (EXPORT's second first-time walk). Compressed by gzip it is 1.5 MB. So a JSON
answer goes compressed when the request's Accept-Encoding asks for gzip, with Vary naming Accept-Encoding, and nothing
else ever does: no image, video, zip or text, no ranged answer, no answer already encoded and no HEAD answer, each held
here byte for byte against the same app without the layer. The iPhone's own requests ask for no coding, so its reads
get the answer as before, with its Content-Length (apps/ios LaptopConnection.swift writes every header itself).

Each request is made by hand, as the ASGI messages a server would pass, so every header and byte is the test's own
(an HTTP client library would add its own Accept-Encoding and undo the coding before a test could see it).
"""

from __future__ import annotations

import asyncio
import gzip
import io
import itertools
import json
import zipfile
from pathlib import Path
from types import SimpleNamespace

import pytest
from starlette.applications import Starlette
from starlette.responses import FileResponse, JSONResponse, PlainTextResponse, Response, StreamingResponse
from starlette.routing import Route

from services.api import JSON_GZIP_LEVEL, JSON_GZIP_MIN_BYTES, JsonCompression, accepts_gzip, create_app

BIG = {"findings": [{"id": f"star-{i}", "flux": i * 1.5, "evidenceClass": "observed"} for i in range(400)]}
SMALL = {"ok": True}
CHROME = "gzip, deflate, br, zstd"


def _bytes_of(value: object) -> bytes:
    return JSONResponse(value).body


def _zip_bytes() -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_STORED) as archive:
        archive.writestr("var_x.png", bytes(range(256)) * 16)
        archive.writestr("var_x.png.json", json.dumps(BIG))
    return out.getvalue()


def _routes(video: Path) -> list[Route]:
    def chunks():
        text = json.dumps(BIG).encode()
        for start in range(0, len(text), 1000):
            yield text[start:start + 1000]

    return [
        Route("/big", lambda request: JSONResponse(BIG)),
        Route("/small", lambda request: JSONResponse(SMALL)),
        Route("/problem", lambda request: Response(json.dumps(BIG), media_type="application/problem+json")),
        Route("/charset", lambda request: Response(json.dumps(BIG), headers={"Content-Type": "application/json; charset=utf-8"})),
        Route("/vary", lambda request: JSONResponse(BIG, headers={"Vary": "Origin"})),
        Route("/stream", lambda request: StreamingResponse(chunks(), media_type="application/json")),
        Route("/encoded", lambda request: Response(gzip.compress(json.dumps(BIG).encode(), mtime=0), media_type="application/json", headers={"Content-Encoding": "gzip"})),
        Route("/partial", lambda request: Response(json.dumps(BIG), status_code=206, media_type="application/json", headers={"Content-Range": "bytes 0-9/99"})),
        Route("/partial-bare", lambda request: Response(json.dumps(BIG), status_code=206, media_type="application/json")),
        Route("/unsatisfiable", lambda request: Response(json.dumps(BIG), status_code=416, media_type="application/json", headers={"Content-Range": "bytes */99"})),
        Route("/not-application", lambda request: Response(json.dumps(BIG), media_type="image/x-sky+json")),
        Route("/at-minimum", lambda request: Response(b'{"a":"' + b"x" * (JSON_GZIP_MIN_BYTES - 8) + b'"}', media_type="application/json")),
        Route("/under-minimum", lambda request: Response(b'{"a":"' + b"x" * (JSON_GZIP_MIN_BYTES - 9) + b'"}', media_type="application/json")),
        Route("/png", lambda request: Response(bytes(range(256)) * 64, media_type="image/png")),
        Route("/zip", lambda request: Response(_zip_bytes(), media_type="application/zip")),
        Route("/text", lambda request: PlainTextResponse("observed " * 400)),
        Route("/video", lambda request: FileResponse(video, media_type="video/mp4")),
    ]


@pytest.fixture()
def apps(tmp_path: Path) -> tuple[JsonCompression, Starlette]:
    video = tmp_path / "clip.mp4"
    video.write_bytes(bytes(range(256)) * 400)
    bare = Starlette(routes=_routes(video))
    return JsonCompression(Starlette(routes=_routes(video))), bare


def call(app, path: str, headers: list[tuple[str, str]], method: str = "GET") -> tuple[int, list[tuple[str, str]], bytes]:
    """One request as a server hands it to the app, and the answer as the app sends it: status, headers, bytes."""

    async def run() -> list[dict]:
        sent: list[dict] = []
        asked = False

        async def receive() -> dict:
            nonlocal asked
            if not asked:
                asked = True
                return {"type": "http.request", "body": b"", "more_body": False}
            await asyncio.sleep(60)
            return {"type": "http.disconnect"}

        async def send(message: dict) -> None:
            sent.append(message)

        scope = {
            "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method, "scheme": "http",
            "path": path, "raw_path": path.encode(), "query_string": b"", "root_path": "",
            "headers": [(name.lower().encode("latin-1"), value.encode("latin-1")) for name, value in headers],
            "client": ("127.0.0.1", 50000), "server": ("localhost", 8000),
        }
        await app(scope, receive, send)
        return sent

    sent = asyncio.run(run())
    start = next(m for m in sent if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return start["status"], [(k.decode("latin-1"), v.decode("latin-1")) for k, v in start["headers"]], body


def header(headers: list[tuple[str, str]], name: str) -> list[str]:
    return [value for key, value in headers if key.lower() == name]


def asking(coding: str | None) -> list[tuple[str, str]]:
    return [("host", "localhost:8000")] + ([("accept-encoding", coding)] if coding is not None else [])


@pytest.mark.parametrize("coding", ["gzip", CHROME, "GZIP", "deflate, gzip;q=0.5", "gzip;q=1.0", "*", "br;q=1, *;q=0.1", " gzip ; q=0.001", "x-gzip"])
def test_a_json_answer_goes_compressed_when_the_request_asks_for_gzip(apps, coding: str) -> None:
    wrapped, bare = apps
    status, headers, body = call(wrapped, "/big", asking(coding))
    _, plain_headers, plain = call(bare, "/big", asking(None))
    assert status == 200
    assert header(headers, "content-encoding") == ["gzip"]
    assert header(headers, "vary") == ["Accept-Encoding"]
    assert header(headers, "content-length") == [str(len(body))]
    assert header(headers, "content-type") == header(plain_headers, "content-type")
    # The very bytes the answer has without the layer, and much smaller on the wire
    assert gzip.decompress(body) == plain == _bytes_of(BIG)
    assert len(body) < len(plain) / 4


@pytest.mark.parametrize("coding", [None, "", "identity", "gzip;q=0", "GZIP;Q=0", "br", "deflate", "zstd", "*;q=0", "gzip;q=0, *", "*, gzip;q=0", "gzipx", "gzip;q=0.000", "x-gzip;q=0"])
def test_a_json_answer_goes_as_it_is_when_the_request_does_not_ask_for_gzip(apps, coding: str | None) -> None:
    wrapped, bare = apps
    status, headers, body = call(wrapped, "/big", asking(coding))
    _, plain_headers, plain = call(bare, "/big", asking(coding))
    assert status == 200
    assert header(headers, "content-encoding") == []
    assert body == plain
    assert header(headers, "content-length") == header(plain_headers, "content-length") == [str(len(plain))]
    # Whether it would have been compressed turns on the request's Accept-Encoding, so a cache is told so
    assert header(headers, "vary") == ["Accept-Encoding"]


def test_the_iphones_own_request_gets_the_answer_as_before_with_its_content_length(apps) -> None:
    # HTTPMessage.request writes these and no other headers (apps/ios LaptopConnection.swift)
    iphone = [("host", "192.168.1.20:8000"), ("user-agent", "AlbedianCapture/1"), ("content-length", "0"), ("connection", "close")]
    wrapped, bare = apps
    status, headers, body = call(wrapped, "/big", iphone)
    _, _, plain = call(bare, "/big", iphone)
    assert (status, header(headers, "content-encoding"), body) == (200, [], plain)
    assert header(headers, "content-length") == [str(len(plain))]


def test_accept_encoding_is_read_as_codings_with_their_weights() -> None:
    assert accepts_gzip(CHROME) and accepts_gzip("*") and accepts_gzip("identity, gzip;q=0.2")
    assert not accepts_gzip("") and not accepts_gzip("gzip;q=0") and not accepts_gzip("gzip;q=0, *")
    assert not accepts_gzip("*;q=0") and not accepts_gzip("compress, br") and not accepts_gzip("gzip;q=bad")
    # A weight over 1 or under 0 is not a weight (RFC 9110, section 12.4.2): the coding is not asked for
    assert not accepts_gzip("gzip;q=2") and not accepts_gzip("gzip;q=-1")


def test_an_answer_of_exactly_the_minimum_goes_compressed_and_one_byte_less_goes_as_it_is(apps) -> None:
    wrapped, bare = apps
    _, headers, body = call(wrapped, "/at-minimum", asking(CHROME))
    assert header(headers, "content-encoding") == ["gzip"]
    assert len(gzip.decompress(body)) == JSON_GZIP_MIN_BYTES
    _, headers, body = call(wrapped, "/under-minimum", asking(CHROME))
    assert header(headers, "content-encoding") == [] and len(body) == JSON_GZIP_MIN_BYTES - 1


def test_gzip_and_its_alias_named_together_ask_with_the_higher_weight() -> None:
    assert accepts_gzip("x-gzip;q=0.5, gzip;q=0") and accepts_gzip("gzip;q=0, x-gzip;q=0.5")
    assert not accepts_gzip("x-gzip;q=0, gzip;q=0")


def test_a_json_answer_too_small_to_gain_goes_as_it_is(apps) -> None:
    wrapped, bare = apps
    _, headers, body = call(wrapped, "/small", asking(CHROME))
    assert len(_bytes_of(SMALL)) < JSON_GZIP_MIN_BYTES
    assert header(headers, "content-encoding") == [] and body == call(bare, "/small", asking(CHROME))[2]
    assert header(headers, "vary") == ["Accept-Encoding"]


@pytest.mark.parametrize("path", ["/problem", "/charset", "/stream"])
def test_json_is_known_by_its_media_type_with_a_charset_or_a_json_suffix_and_a_streamed_one_goes_whole(apps, path: str) -> None:
    wrapped, bare = apps
    _, headers, body = call(wrapped, path, asking(CHROME))
    _, _, plain = call(bare, path, asking(None))
    assert header(headers, "content-encoding") == ["gzip"]
    assert gzip.decompress(body) == plain
    assert header(headers, "content-length") == [str(len(body))]


def test_a_vary_the_answer_already_names_is_kept_with_accept_encoding_beside_it(apps) -> None:
    wrapped, _ = apps
    _, headers, _ = call(wrapped, "/vary", asking(CHROME))
    assert header(headers, "vary") == ["Origin, Accept-Encoding"]


@pytest.mark.parametrize("path", ["/png", "/zip", "/text", "/video", "/encoded", "/partial", "/partial-bare", "/unsatisfiable", "/not-application"])
def test_never_an_image_a_video_a_zip_text_an_answer_already_encoded_or_a_partial_one(apps, path: str) -> None:
    wrapped, bare = apps
    # The whole answer, headers and bytes, exactly as the app without the layer sends it
    assert call(wrapped, path, asking(CHROME)) == call(bare, path, asking(CHROME))


def test_never_a_ranged_answer_of_a_video_nor_a_json_answer_to_a_ranged_request(apps) -> None:
    wrapped, bare = apps
    ranged = asking(CHROME) + [("range", "bytes=100-299")]
    got = call(wrapped, "/video", ranged)
    assert got == call(bare, "/video", ranged)
    assert got[0] == 206 and len(got[2]) == 200
    status, headers, body = call(wrapped, "/big", ranged)
    assert (status, header(headers, "content-encoding"), body) == (200, [], call(bare, "/big", ranged)[2])


def test_a_head_answer_goes_as_it_is(apps) -> None:
    wrapped, bare = apps
    assert call(wrapped, "/big", asking(CHROME), method="HEAD") == call(bare, "/big", asking(CHROME), method="HEAD")


def test_the_level_is_the_one_measured_on_the_sample_solve() -> None:
    # gzip level 6 packed the sample's 11.92 MB solve to 1.51 MB in 65 ms; level 9 saved 0.7 percent more for 24 ms
    # (EXPORT's .units/jsongz/levels.txt, 28 Nov)
    assert JSON_GZIP_LEVEL == 6
    assert JSON_GZIP_MIN_BYTES == 1024


def test_one_answer_goes_out_in_the_same_bytes_whatever_the_clock_says(apps, monkeypatch) -> None:
    # AUDIT-C's K9: a gzip header carries a time (RFC 1952: bytes 4 to 7) and the layer writes 0 there, so one answer
    # has one set of bytes on every request. Asked for no time, gzip.compress writes the clock's on Python 3.12 (CI's
    # py312-distro) and 0 on 3.14, so the clock gzip reads moves a day between the two requests here
    ticks = itertools.count(1_700_000_000, 86_400)
    monkeypatch.setattr(gzip, "time", SimpleNamespace(time=lambda: float(next(ticks))))
    wrapped, _ = apps
    _, _, first = call(wrapped, "/big", asking("gzip"))
    _, _, second = call(wrapped, "/big", asking("gzip"))
    assert first[:2] == b"\x1f\x8b"
    assert first[4:8] == bytes(4)
    assert first == second


def test_the_app_compresses_its_own_json_answers_and_keeps_cors_on_them() -> None:
    app = create_app()
    page = [("host", "localhost:8000"), ("origin", "http://localhost:5173"), ("accept-encoding", CHROME)]
    status, headers, body = call(app, "/openapi.json", page)
    assert status == 200
    assert header(headers, "content-encoding") == ["gzip"]
    assert "Accept-Encoding" in ", ".join(header(headers, "vary"))
    assert header(headers, "access-control-allow-origin") == ["http://localhost:5173"]
    spec = json.loads(gzip.decompress(body))
    assert "/api/health" in spec["paths"]
    iphone = [("host", "localhost:8000"), ("user-agent", "AlbedianCapture/1"), ("content-length", "0"), ("connection", "close")]
    status, headers, plain = call(app, "/openapi.json", iphone)
    assert (status, header(headers, "content-encoding")) == (200, [])
    assert plain == gzip.decompress(body)
