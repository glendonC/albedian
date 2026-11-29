"""first-use-sample-three (DECIDED-BY-LEAD 25 Nov 08:00): the laptop's server makes the sample at its own start when it
is not there yet, in the background, by the setup step itself (`scripts/make_samples.py` started as its own process),
only when `ALBEDIAN_SAMPLES_AT_START` is `1` (the field run sets it, scripts/field.mjs), so a test or CI never fetches
or solves; the server starts and serves while it runs, and stops it with itself if it is still running."""

from __future__ import annotations

import subprocess
import sys
from typing import Any

from fastapi.testclient import TestClient
import pytest

from services.api import create_app
from services.samples import make


class _Step:
    def __init__(self, running: bool) -> None:
        self.running, self.stopped = running, False

    def poll(self) -> Any:
        return None if self.running else 0

    def terminate(self) -> None:
        self.stopped = True


def test_nothing_starts_unless_the_field_run_asks() -> None:
    started: list[Any] = []
    for environ in ({}, {"ALBEDIAN_SAMPLES_AT_START": "0"}, {"ALBEDIAN_SAMPLES_AT_START": "yes"}):
        assert make.start_making_samples(environ=environ, popen=lambda *a, **k: started.append(a)) is None, environ
    assert started == []


def test_asked_it_starts_the_setup_step_itself_and_does_not_wait() -> None:
    calls: list[tuple[Any, dict[str, Any]]] = []
    step = _Step(running=True)

    def popen(args: Any, **kwargs: Any) -> _Step:
        calls.append((args, kwargs))
        return step

    assert make.start_making_samples(environ={"ALBEDIAN_SAMPLES_AT_START": "1"}, popen=popen) is step
    [(args, kwargs)] = calls
    assert args == [sys.executable, str(make.ROOT / "scripts" / "make_samples.py")]
    assert kwargs["cwd"] == make.ROOT
    assert kwargs["stdout"] == kwargs["stderr"] == kwargs["stdin"] == subprocess.DEVNULL


def test_a_step_that_cannot_start_is_logged_by_its_kind(caplog: pytest.LogCaptureFixture) -> None:
    def popen(*args: Any, **kwargs: Any) -> Any:
        raise FileNotFoundError("/private/path/python")

    assert make.start_making_samples(environ={"ALBEDIAN_SAMPLES_AT_START": "1"}, popen=popen) is None
    assert [r.getMessage() for r in caplog.records if r.name == "albedian.samples"] == ["sample not started: FileNotFoundError"]


@pytest.mark.parametrize("running", [True, False])
def test_the_server_starts_it_and_stops_it_with_itself(monkeypatch: pytest.MonkeyPatch, running: bool) -> None:
    step = _Step(running)
    monkeypatch.setattr(make, "start_making_samples", lambda *a, **k: step)
    with TestClient(create_app(), base_url="http://127.0.0.1:8000") as client:
        assert client.get("/api/health").status_code == 200
        assert not step.stopped
    assert step.stopped is running


# sample-ready-at-start-one: the health route says the server is still starting while the step it started at its own
# start is making the sample, and ok once that step has ended, so the field start says it is ready only then and the
# first page a person opens has the sample (UIUX's first minute on main f0b4a8047: the start said ready about 12 s
# before the sample's solve was made on a clean clone). Every other field and the status code stay as they were, so the
# phone's check of the laptop (apps/ios LaptopHealth: 2xx and the service's name) answers the same throughout.
@pytest.mark.parametrize("ended", [0, 1, -15])
def test_health_says_starting_while_the_start_step_makes_the_sample_and_ok_once_it_has_ended(
    monkeypatch: pytest.MonkeyPatch, ended: int
) -> None:
    class _Ending(_Step):
        def poll(self) -> Any:
            return None if self.running else ended

    step = _Ending(running=True)
    monkeypatch.setattr(make, "start_making_samples", lambda *a, **k: step)
    with TestClient(create_app(), base_url="http://127.0.0.1:8000") as client:
        making = client.get("/api/health")
        assert making.status_code == 200
        assert making.json()["status"] == "starting"
        step.running = False
        done = client.get("/api/health")
        assert done.status_code == 200
        assert done.json()["status"] == "ok"
        assert {**making.json(), "status": "ok"} == done.json()
        assert done.json()["service"] == "albedian-observation-media-runtime"


def test_health_is_ok_from_the_first_answer_when_the_start_made_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(make, "start_making_samples", lambda *a, **k: None)
    with TestClient(create_app(), base_url="http://127.0.0.1:8000") as client:
        assert client.get("/api/health").json()["status"] == "ok"


def test_a_health_answer_outside_a_started_server_is_ok() -> None:
    # The route asked of an app whose start never ran (no lifespan, as a test client used without `with`)
    client = TestClient(create_app(), base_url="http://127.0.0.1:8000")
    assert client.get("/api/health").json()["status"] == "ok"
