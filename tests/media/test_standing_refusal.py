"""refused-on-visit-one (the lead's ruling (a) at 08:45 on 1 Dec, from RESTORE-PHOTO's first-time walk of the restore):
the variants route names the refusal that stands, so a later visit shows it and offers no Restore that would run two
minutes to the same refusal.

The refusal that stands is the upload's newest restoration of the request Restore sends (`{"kind": "restoration"}`),
when that job ended rejected, was made by the restore's producer at its current revision (the runner's own rule for an
answer that is current, `Producer.made`), and its attempt is listed. A refusal of an older revision, a newer job of any
other ending, a job still at work, another request's refusal and a display copy's refusal are never named: Restore then
runs as today. The key's value is the contract's `StandingRefusal`, in both languages.
"""

from __future__ import annotations

import json
from typing import Any, Optional

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image
import io

from services.api import create_app
from services.contracts import jobs as job_contracts
from services.contracts import media as contracts
from services.ingest import router as ingest_router
from services.ingest.job_store import JobStore, new_job_id
from services.ingest.store import IngestStore
from services.media import jobs as media_jobs

PLAIN = {"kind": "restoration"}
REVISION = media_jobs.MEDIA_PRODUCER.revision
INSTANTS = ("createdAtUTC", "startedAtUTC", "finishedAtUTC", "cancelRequestedAtUTC")


def _job_templates() -> dict[tuple[str, str], dict[str, Any]]:
    """The job contract's own valid media samples by (kind, state), the first of each, and the three it has none of:
    a restoration queued or at work, and a display copy refused, each made from the nearest sample."""
    found: dict[tuple[str, str], dict[str, Any]] = {}
    for record in job_contracts.build_job_samples()["valid"]:
        found.setdefault((record["kind"], record["state"]), record)
    rejected, copy_running = found[("restoration", "rejected")], found[("display_copy", "running")]
    running = {k: v for k, v in copy_running.items() if k != "cancelRequestedAtUTC"}
    found[("restoration", "running")] = {**running, "kind": "restoration", "request": PLAIN, "stages": rejected["stages"][:1]}
    found[("restoration", "queued")] = {k: v for k, v in running.items() if k not in ("startedAtUTC", "producer")} | {
        "kind": "restoration", "state": "queued", "request": PLAIN, "stages": []}
    copy_stages = [s for s in rejected["stages"] if s["stage"] in ("decode", "encode", "write", "verify")]
    found[("display_copy", "rejected")] = {**rejected, "kind": "display_copy", "request": {"kind": "display_copy"}, "stages": copy_stages}
    return found


TEMPLATES = _job_templates()


@pytest.fixture()
def client(tmp_path):
    # Each test's jobs an hour apart from one in the morning, so the file's tests never run out of hours
    global _hours
    _hours = iter(range(1, 24))
    uploads = IngestStore(tmp_path / "store", max_bytes=200_000_000)
    app = create_app()
    app.dependency_overrides[ingest_router.get_ingest_store] = lambda: uploads
    with TestClient(app) as test_client:
        test_client.uploads = uploads
        yield test_client


def png(seed: int = 5) -> bytes:
    pixels = np.random.default_rng(seed).integers(0, 256, (48, 64, 3), dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(pixels, "RGB").save(buf, format="PNG")
    return buf.getvalue()


def upload(client) -> str:
    answer = client.post("/api/ingest", content=png(), headers={"content-type": "image/png"})
    assert answer.status_code in (200, 201), answer.text
    return answer.json()["sourceAsset"]["sha256"]


def rejected_attempt_sample() -> dict[str, Any]:
    return next(a for a in contracts.build_media_samples()["valid"]["ProcessingAttempt"] if a["status"] == "rejected")


_hours = iter(range(1, 24))


def failed_attempt_sample() -> dict[str, Any]:
    return next(a for a in contracts.build_media_samples()["valid"]["ProcessingAttempt"] if a["status"] == "failed")


# refused-on-visit-two (LEAD ANSWER to EXPORT 12:56 on 1 Dec, from RESTORE-CLIP's walk, B1): the restore's measured
# refusals, which end a job failed with their own sentence and a kept failed attempt (review rows C20 and C36, the photo's
# and the clip's form), each "so it was not restored."
MEASURED = (
    "Your photo's colour profile cannot be carried into a restored copy, so it was not restored.",
    "This photo's sky is so close to black that its faintest noise is cut off, so it was not restored.",
    "This clip's sky is so close to black that its faintest noise is cut off, so it was not restored.",
)


def store_job(client, sha: str, state: str, *, request: dict = PLAIN, kind: str = "restoration",
              revision: int = REVISION, keep_attempt: bool = True, error: Optional[str] = None,
              names_attempt: bool = True, attempt_reason: Optional[str] = None,
              attempt_job: Optional[str] = None, attempt_status: str = "failed",
              named_id: Optional[str] = None) -> tuple[str, Optional[str]]:
    """A job record of the upload in the contract's shape for its kind and state, each one an hour after the last, with
    its kept attempt for a refused one, and for a failed one given `error` its kept failed attempt (`attempt_reason`
    and `attempt_job` put another reason or job in it, `attempt_status` another status; `names_attempt` False leaves
    the record naming none, as the runner writes a failed ending, and `named_id` names another); (job id, attempt id)."""
    hour = next(_hours)
    job_id = new_job_id(sha)
    graph = media_jobs.subject(sha, request)
    record = {**TEMPLATES[(kind, state)], "id": job_id, "sourceAssetSha256": sha, "request": request, "graphId": graph}
    for name in INSTANTS:
        if name in record:
            record[name] = record[name].replace("T19:", f"T{hour:02d}:")
    if "producer" in record:
        record["producer"] = {"name": media_jobs.MEDIA_PRODUCER.name, "revision": revision}
    attempt_id = None
    if "attemptId" in record:
        attempt_id = "att_" + job_id[4:20]
        record["attemptId"] = attempt_id
    if "variantId" in record:
        record["variantId"] = "var_" + job_id[4:20]
    kept = None
    if state == "rejected" and keep_attempt:
        kept = {**rejected_attempt_sample(), "id": attempt_id}
    if state == "failed" and error is not None:
        record["error"] = error
        attempt_id = "att_" + job_id[4:20]
        if names_attempt:
            record["attemptId"] = named_id or attempt_id
        else:
            record.pop("attemptId", None)
        if keep_attempt:
            kept = {**failed_attempt_sample(), "id": attempt_id, "failureReason": attempt_reason or error,
                    "status": attempt_status}
    if kept is not None:
        kept = {**kept, "sourceSha256": sha, "graphId": graph, "jobId": attempt_job or job_id,
                "startedAtUTC": record["startedAtUTC"], "finishedAtUTC": record["finishedAtUTC"]}
        folder = client.uploads.folder(sha) / "attempts"
        folder.mkdir(exist_ok=True)
        (folder / f"{attempt_id}.json").write_text(json.dumps(kept))
    JobStore(client.uploads).write_record(record)
    return job_id, attempt_id


def listing(client, sha: str) -> dict[str, Any]:
    answer = client.get(f"/api/media/{sha}/variants")
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_an_upload_never_restored_names_no_standing_refusal(client) -> None:
    sha = upload(client)
    assert "standingRefusal" not in listing(client, sha)


def test_a_refusal_at_the_restores_current_revision_stands_and_the_contract_takes_it(client) -> None:
    sha = upload(client)
    _, attempt = store_job(client, sha, "rejected")
    body = listing(client, sha)
    assert body["standingRefusal"] == {"attemptId": attempt}
    contracts.StandingRefusal.model_validate(body["standingRefusal"])
    # The attempt it names is listed beside it, with the reason and the count the visit says
    named = [a for a in body["attempts"] if a["id"] == attempt]
    assert len(named) == 1 and named[0]["rejection"] == "unconfirmed_points" and named[0]["gate"]["unconfirmedPointCount"] >= 1


def test_a_refusal_made_by_an_older_revision_does_not_stand_so_restore_runs_anew(client) -> None:
    sha = upload(client)
    store_job(client, sha, "rejected", revision=REVISION - 1)
    assert "standingRefusal" not in listing(client, sha)


def test_a_refusal_whose_attempt_is_not_kept_does_not_stand(client) -> None:
    sha = upload(client)
    store_job(client, sha, "rejected", keep_attempt=False)
    assert "standingRefusal" not in listing(client, sha)


@pytest.mark.parametrize("later", ["succeeded", "failed", "canceled", "interrupted", "running", "queued"])
def test_a_newer_restoration_of_any_other_ending_or_still_at_work_leaves_no_refusal_standing(client, later: str) -> None:
    sha = upload(client)
    store_job(client, sha, "rejected")
    store_job(client, sha, later)
    assert "standingRefusal" not in listing(client, sha)


def test_the_newest_of_two_refusals_stands(client) -> None:
    sha = upload(client)
    store_job(client, sha, "rejected", revision=REVISION - 1)
    _, newest = store_job(client, sha, "rejected")
    assert listing(client, sha)["standingRefusal"] == {"attemptId": newest}


def test_a_refusal_after_a_ready_restoration_stands(client) -> None:
    sha = upload(client)
    store_job(client, sha, "succeeded")
    _, attempt = store_job(client, sha, "rejected")
    assert listing(client, sha)["standingRefusal"] == {"attemptId": attempt}


def test_another_requests_refusal_and_a_display_copys_refusal_never_stand(client) -> None:
    # Restore asks for the plain restoration; a refusal of another request is not what it would run again
    sha = upload(client)
    store_job(client, sha, "rejected", request={"kind": "restoration", "exposureEv": 1.5})
    store_job(client, sha, "rejected", request={"kind": "display_copy"}, kind="display_copy")
    assert "standingRefusal" not in listing(client, sha)


def test_a_plain_refusal_stands_beside_another_requests_newer_refusal(client) -> None:
    sha = upload(client)
    _, plain = store_job(client, sha, "rejected")
    store_job(client, sha, "rejected", request={"kind": "restoration", "exposureEv": 1.5})
    assert listing(client, sha)["standingRefusal"] == {"attemptId": plain}


# refused-on-visit-two (LEAD ANSWER to EXPORT 12:56 on 1 Dec): a measured refusal ends the job failed, not rejected, so
# it stands as well: the newest plain restoration failed with one of the restore's measured refusals, at its current
# revision, its kept failed attempt of that job with that sentence named, for a photo and for a clip alike


def test_the_measured_refusals_are_the_contracts_three_sentences_that_end_not_restored() -> None:
    from services.media import router as media_router

    assert media_router.MEASURED_REFUSALS == frozenset(MEASURED)
    assert all(sentence in contracts.FAILURE_SENTENCES for sentence in MEASURED)


@pytest.mark.parametrize("sentence", MEASURED)
@pytest.mark.parametrize("names_attempt", [False, True], ids=["as the runner ends it", "naming its attempt"])
def test_a_measured_refusal_at_the_current_revision_stands_and_names_its_failed_attempt(client, sentence: str, names_attempt: bool) -> None:
    sha = upload(client)
    _, attempt = store_job(client, sha, "failed", error=sentence, names_attempt=names_attempt)
    body = listing(client, sha)
    assert body["standingRefusal"] == {"attemptId": attempt}
    contracts.StandingRefusal.model_validate(body["standingRefusal"])
    named = [a for a in body["attempts"] if a["id"] == attempt]
    assert len(named) == 1 and named[0]["status"] == "failed" and named[0]["failureReason"] == sentence


def test_a_measured_refusal_made_by_an_older_revision_does_not_stand(client) -> None:
    sha = upload(client)
    store_job(client, sha, "failed", error=MEASURED[2], revision=REVISION - 1)
    assert "standingRefusal" not in listing(client, sha)


@pytest.mark.parametrize("sentence", [
    "The restoration stopped at its time limit.",
    "The restoration stopped on an internal error.",
    "The original changed while the job ran.",
    "The file could not be decoded.",
])
def test_a_failure_that_is_not_a_measured_refusal_never_stands_so_restore_runs_anew(client, sentence: str) -> None:
    sha = upload(client)
    store_job(client, sha, "failed", error=sentence)
    assert "standingRefusal" not in listing(client, sha)


def test_a_measured_refusal_stands_only_with_its_own_kept_attempt(client) -> None:
    # None kept; one kept with another sentence; one kept for another job; one kept that did not fail; the record
    # naming an attempt that is not the one kept for it
    for kwargs in ({"keep_attempt": False}, {"attempt_reason": MEASURED[0]}, {"attempt_job": "job_" + "0" * 24},
                   {"attempt_status": "rejected"}, {"named_id": "att_" + "0" * 16}):
        sha = upload(client)
        store_job(client, sha, "failed", error=MEASURED[1], **kwargs)
        assert "standingRefusal" not in listing(client, sha), kwargs


def test_a_measured_refusal_of_another_request_or_under_a_newer_job_does_not_stand(client) -> None:
    sha = upload(client)
    store_job(client, sha, "failed", error=MEASURED[2], request={"kind": "restoration", "exposureEv": 1.5})
    assert "standingRefusal" not in listing(client, sha)
    _, plain = store_job(client, sha, "failed", error=MEASURED[2])
    assert listing(client, sha)["standingRefusal"] == {"attemptId": plain}
    store_job(client, sha, "running")
    assert "standingRefusal" not in listing(client, sha)


def test_a_refusal_after_a_measured_refusal_stands_as_the_newest(client) -> None:
    sha = upload(client)
    store_job(client, sha, "failed", error=MEASURED[1])
    _, rejected = store_job(client, sha, "rejected")
    assert listing(client, sha)["standingRefusal"] == {"attemptId": rejected}
