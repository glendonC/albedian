"""The bounded pool a clip's frames run in (design section 10, "Frames in a pool of worker processes"; REQ-RST-7.7,
8.9): runs of consecutive frames, each with the neighbours its window needs, handed to at most `workers` processes
at a time, their results back in frame order, the same whatever the pool's size, and each worker's peak memory.

The work functions are module-level, so a spawned worker imports them by this module's name. Every test uses at most
two workers: the lane's limit of two processes for test runs (the default pool is for the product, design section 10).
"""

from __future__ import annotations

import multiprocessing
import os
import time

import numpy as np
import pytest
from hypothesis import HealthCheck, example, given, settings
from hypothesis import strategies as st

from services.media import clip_io, frame_pool, temporal
from test_photo_path import SOURCE_MARKERS, numeric_constants


def frame_numbers(count: int) -> list[int]:
    return list(range(count))


# ---------------------------------------------------------------------------------------------------------------
# The runs
# ---------------------------------------------------------------------------------------------------------------


@settings(max_examples=60, deadline=None)
@given(count=st.integers(0, 60), run_frames=st.integers(1, 10), window=st.integers(0, 4))
@example(count=0, run_frames=8, window=3)
@example(count=1, run_frames=8, window=3)
@example(count=17, run_frames=8, window=3)
@example(count=16, run_frames=8, window=0)
def test_the_runs_cover_every_frame_once_in_order_with_the_neighbours_their_window_needs(count: int, run_frames: int,
                                                                                         window: int) -> None:
    frames = frame_numbers(count)
    made = list(frame_pool.runs(iter(frames), run_frames=run_frames, window=window))
    produced = [run.first + k for run in made for k in range(run.count)]
    assert produced == frames
    for run in made:
        assert 1 <= run.count <= run_frames
        assert run.before == min(window, run.first)
        after = min(window, count - (run.first + run.count))
        assert list(run.frames) == frames[run.first - run.before: run.first + run.count + after]
        # The run's own frames, without the neighbours
        assert list(run.own()) == frames[run.first: run.first + run.count]


def test_a_run_is_handed_out_before_the_frames_after_its_window_are_read() -> None:
    read = []

    def source():
        for k in range(40):
            read.append(k)
            yield k

    for run in frame_pool.runs(source(), run_frames=8, window=3):
        # The frames read so far end at the last neighbour this run needs
        last_needed = run.first + run.count + 3 - 1
        assert max(read) <= min(39, last_needed)
    assert read == list(range(40))


def test_the_runs_hold_no_more_frames_than_one_run_and_its_window() -> None:
    held = frame_pool.held_frames(run_frames=8, window=3)
    assert held == 8 + 2 * 3
    assert frame_pool.RUN_FRAMES == 8 and frame_pool.WINDOW_FRAMES == temporal.WINDOW_FRAMES


# ---------------------------------------------------------------------------------------------------------------
# The pool
# ---------------------------------------------------------------------------------------------------------------


def square_own(run: frame_pool.Run) -> list[int]:
    return [value * value for value in run.own()]


def slow_first(run: frame_pool.Run) -> list[int]:
    # Earlier runs take longer, so later runs finish first
    time.sleep(0.15 if run.first == 0 else 0.0)
    return [value * value for value in run.own()]


def neighbours_sum(run: frame_pool.Run) -> list[float]:
    """A stand-in for the frame work: each output frame is a sum over its window, as the merge reads its neighbours."""
    values = list(run.frames)
    out = []
    for k in range(run.count):
        centre = run.before + k
        out.append(float(np.sum(values[max(0, centre - 3): centre + 4])))
    return out


def fails_at_three(run: frame_pool.Run) -> list[int]:
    if run.first <= 3 < run.first + run.count:
        raise ValueError("run with frame 3")
    return list(run.own())


def holds_memory(run: frame_pool.Run) -> list[int]:
    block = np.ones(48 * 2**20, dtype=np.uint8)
    return [int(block[0]) + value for value in run.own()]


def own_pid(run: frame_pool.Run) -> list[int]:
    return [os.getpid() for _ in run.own()]


def inner_threads(run: frame_pool.Run) -> list[tuple]:
    return [tuple(os.environ.get(name) for name in frame_pool.INNER_THREAD_VARIABLES) for _ in run.own()]


# A worker's exit is waited for at most this long [proposed: the executor joins its workers on shutdown, so they are gone
# at once; ten seconds covers a loaded machine]
EXIT_BOUND_SEC = 10.0


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def workers_gone(pool: frame_pool.FramePool) -> bool:
    """The pool started workers, and every one of them, by its own process id, is gone within the bound. Other
    tests' processes are not looked at."""
    pids = pool.worker_pids
    assert pids and os.getpid() not in pids
    deadline = time.monotonic() + EXIT_BOUND_SEC
    while any(alive(pid) for pid in pids) and time.monotonic() < deadline:
        time.sleep(0.05)
    return not any(alive(pid) for pid in pids)


@pytest.mark.parametrize("workers", [1, 2])
def test_results_come_back_in_frame_order(workers: int) -> None:
    frames = frame_numbers(30)
    with frame_pool.FramePool(slow_first, workers=workers) as pool:
        out = list(pool.map(frame_pool.runs(iter(frames), run_frames=4, window=3)))
    assert out == [value * value for value in frames]
    assert workers_gone(pool) and len(pool.worker_pids) <= workers


def test_the_result_is_the_same_whatever_the_pools_size() -> None:
    frames = frame_numbers(45)
    results = []
    for workers in (1, 2):
        with frame_pool.FramePool(neighbours_sum, workers=workers) as pool:
            results.append(list(pool.map(frame_pool.runs(iter(frames), run_frames=8, window=3))))
    serial = [float(np.sum(frames[max(0, k - 3): k + 4])) for k in frames]
    assert results[0] == results[1] == serial


def test_no_more_runs_are_handed_out_than_there_are_workers() -> None:
    drawn = []

    def counted(source):
        for run in source:
            drawn.append(run.first)
            yield run

    with frame_pool.FramePool(square_own, workers=2) as pool:
        for k, _ in enumerate(pool.map(counted(frame_pool.runs(iter(frame_numbers(40)), run_frames=1, window=0)))):
            # When result k is handed back, runs 0 to k are done and at most two more are in the pool
            assert len(drawn) <= k + 1 + 2
    assert len(drawn) == 40


def test_each_worker_runs_its_maths_libraries_on_one_thread_and_the_callers_environment_stays(monkeypatch) -> None:
    # pool-threads-one [decided 2026-11-25 by the lead at the 01:40 stamp]: a worker's maths libraries are held to one
    # thread each, so a library that threads (OpenBLAS on Linux) never asks for workers times cores; measured no slower
    # and identical to the byte on the public clip at the default pool; the caller's own environment is left as it was
    assert set(frame_pool.INNER_THREAD_VARIABLES) >= {"OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"}
    monkeypatch.setenv("OMP_NUM_THREADS", "7")
    monkeypatch.delenv("VECLIB_MAXIMUM_THREADS", raising=False)
    with frame_pool.FramePool(inner_threads, workers=2) as pool:
        seen = list(pool.map(frame_pool.runs(iter(frame_numbers(6)), run_frames=1, window=0)))
    assert seen == [("1",) * len(frame_pool.INNER_THREAD_VARIABLES)] * 6
    assert os.environ["OMP_NUM_THREADS"] == "7" and "VECLIB_MAXIMUM_THREADS" not in os.environ


def test_the_work_runs_in_the_pools_own_processes() -> None:
    with frame_pool.FramePool(own_pid, workers=2) as pool:
        pids = set(pool.map(frame_pool.runs(iter(frame_numbers(24)), run_frames=2, window=0)))
    assert os.getpid() not in pids and 1 <= len(pids) <= 2
    # The workers that ran the work are the ones the pool says it started
    assert pids <= pool.worker_pids and workers_gone(pool)


def test_a_failure_in_a_run_ends_the_pool_and_reaches_the_caller() -> None:
    pool = frame_pool.FramePool(fails_at_three, workers=2)
    with pytest.raises(ValueError, match="run with frame 3"):
        with pool:
            list(pool.map(frame_pool.runs(iter(frame_numbers(20)), run_frames=2, window=1)))
    assert workers_gone(pool)


def test_leaving_early_ends_the_workers() -> None:
    with frame_pool.FramePool(square_own, workers=2) as pool:
        for value in pool.map(frame_pool.runs(iter(frame_numbers(200)), run_frames=1, window=0)):
            if value >= 9:
                break
    assert workers_gone(pool)


def test_the_pool_records_its_workers_peak_memory() -> None:
    with frame_pool.FramePool(holds_memory, workers=2) as pool:
        list(pool.map(frame_pool.runs(iter(frame_numbers(6)), run_frames=2, window=0)))
    # Each worker held 48 MiB at once; the parent held none of it
    assert pool.worker_peak_bytes >= 48 * 2**20
    with frame_pool.FramePool(square_own, workers=1) as idle:
        list(idle.map(frame_pool.runs(iter(frame_numbers(2)), run_frames=2, window=0)))
    assert 0 < idle.worker_peak_bytes < pool.worker_peak_bytes


def peak_after(run: frame_pool.Run) -> list[int]:
    """Run 0 holds 64 MiB and stays 3 s, so the other worker takes run 1; each reports its worker's own peak."""
    if run.first == 0:
        block = np.ones(64 * 2**20, dtype=np.uint8)
        time.sleep(3.0)
        del block
    return [clip_io.peak_memory().self_bytes for _ in run.own()]


def sleep_a_while(seconds: float) -> None:
    time.sleep(seconds)


def test_another_live_process_does_not_count_against_the_pool() -> None:
    # A child of the test process that is none of the pool's, alive throughout, as another test's worker can be
    other = multiprocessing.get_context("spawn").Process(target=sleep_a_while, args=(30.0,))
    other.start()
    try:
        with frame_pool.FramePool(square_own, workers=2) as pool:
            list(pool.map(frame_pool.runs(iter(frame_numbers(8)), run_frames=2, window=0)))
        assert other.pid not in pool.worker_pids
        assert workers_gone(pool) and other.is_alive()
    finally:
        other.terminate()
        other.join(EXIT_BOUND_SEC)


def test_the_pools_peak_is_the_largest_of_its_workers_not_the_last() -> None:
    with frame_pool.FramePool(peak_after, workers=2) as pool:
        peaks = list(pool.map(frame_pool.runs(iter(frame_numbers(2)), run_frames=1, window=0)))
    # The last report is the lighter worker's
    assert peaks[0] > peaks[1]
    assert pool.worker_peak_bytes >= peaks[0]


def test_a_pool_of_no_workers_is_refused() -> None:
    with pytest.raises(ValueError):
        frame_pool.FramePool(square_own, workers=0)


GIB = 2**30
# The public sample clip's frame, 1920 x 1080
PUBLIC_FRAME = 1920 * 1080


@pytest.fixture
def machine(monkeypatch: pytest.MonkeyPatch):
    """Sets the cores and the memory the pool reads (None: the system reports none), with no limit in the
    environment."""
    monkeypatch.delenv(frame_pool.WORKERS_LIMIT_ENV, raising=False)

    def set_machine(cores, memory) -> None:
        monkeypatch.setattr(os, "cpu_count", lambda: cores)
        monkeypatch.setattr(frame_pool, "machine_memory_bytes", lambda: memory)

    return set_machine


# clip-workers-one (decided by the lead at the 16:24 stamp of 27 Nov): the machine's cores less two, so the app and the
# machine keep two, and at least one; 16 on this laptop's 18, where half gave 9
@pytest.mark.parametrize("cores,expected", [(None, 1), (1, 1), (2, 1), (3, 1), (4, 2), (8, 6), (18, 16)])
def test_the_default_pool_is_the_cores_less_two_and_at_least_one(machine, cores, expected) -> None:
    machine(cores, None)
    assert frame_pool.default_workers(PUBLIC_FRAME) == expected


def test_on_this_laptop_the_public_clips_pool_is_the_cores_less_two(machine) -> None:
    # clip-workers-memory-one and clip-measure-memory-one: 18 cores and 64 GiB; the public clip's measure finds no
    # noise table (`fine_detail_mostly_zero`), and with the measure out of the job's own process half the memory holds
    # that process and the 16 workers clip-workers-one gave it
    machine(18, 64 * GIB)
    assert frame_pool.default_workers(PUBLIC_FRAME, table=False) == 16


@pytest.mark.parametrize("memory,cores,frame,table,expected", [
    (8, 8, 1920 * 1080, False, 1), (8, 8, 3840 * 2160, False, 1), (8, 8, 7680 * 4320, False, 1),
    (16, 10, 1920 * 1080, False, 3), (16, 10, 1920 * 1080, True, 2), (16, 10, 3840 * 2160, False, 1),
    (16, 10, 7680 * 4320, False, 1), (64, 18, 1920 * 1080, True, 10), (64, 18, 3840 * 2160, False, 3),
    (64, 18, 3840 * 2160, True, 2), (64, 18, 7680 * 4320, False, 1)])
def test_a_small_laptops_pool_is_as_many_workers_as_its_memory_holds(machine, memory, cores, frame, table,
                                                                     expected) -> None:
    # clip-workers-memory-one: a judge's laptop of 8 GiB and 8 cores, or 16 GiB and 10, at 1080p, 4K and 8K, by the
    # measured footprints, with and without a noise table; at 4K and above one worker is the most they hold, and this
    # laptop's 4K pool is 3 or 2, not 16 (clip-measure-memory-one: the measure out of the job's own process)
    machine(cores, memory * GIB)
    assert frame_pool.default_workers(frame, table=table) == expected


def test_a_pool_of_many_holds_one_measure_process_not_one_for_each_worker() -> None:
    # clip-measure-memory-one: the measure's process is one whatever the pool, so with many workers the job's peak is
    # its restore's
    assert frame_pool.job_bytes(PUBLIC_FRAME, 16, False) == frame_pool.pool_bytes(PUBLIC_FRAME, 16, False)
    assert frame_pool.job_bytes(PUBLIC_FRAME, 16, True) == frame_pool.pool_bytes(PUBLIC_FRAME, 16, True)


@pytest.mark.parametrize("table", [False, True])
def test_at_4k_the_jobs_peak_is_its_measures_and_a_16_gib_laptop_holds_it(table) -> None:
    # clip-measure-memory-one: at one worker the measure's own process is the job's largest stage at 4K, about 16 GB
    # with the job's own: under a 16 GiB laptop's whole memory, though over its half [open: on 8 GiB it is not]
    frame = 3840 * 2160
    assert frame_pool.job_bytes(frame, 1, table) > frame_pool.pool_bytes(frame, 1, table)
    assert 15 * 10**9 < frame_pool.job_bytes(frame, 1, table) < 16 * GIB


def test_a_machine_with_no_memory_for_one_worker_still_has_one(machine) -> None:
    machine(18, GIB // 4)
    assert frame_pool.default_workers(PUBLIC_FRAME) == 1
    assert frame_pool.default_workers(8192 * 4352) == 1


def test_where_the_system_reports_no_memory_the_pool_is_its_cores(machine) -> None:
    machine(8, None)
    assert frame_pool.default_workers(8192 * 4352) == 6


def test_a_frame_of_no_pixels_is_refused(machine) -> None:
    machine(8, 8 * GIB)
    for refused in (0, -1):
        with pytest.raises(ValueError):
            frame_pool.default_workers(refused)


@settings(max_examples=200, deadline=None)
@given(cores=st.integers(1, 128), memory=st.integers(GIB // 4, 512 * GIB), width=st.integers(2, 16384),
       height=st.integers(2, 16384), larger=st.integers(1, 4), table=st.booleans())
def test_the_pool_is_the_most_workers_whose_job_fits_in_its_share_of_memory_and_no_more_than_the_cores_allow(
        cores: int, memory: int, width: int, height: int, larger: int, table: bool) -> None:
    # clip-workers-memory-one (AUDIT-B's open point on clip-workers-one): a small machine with many cores does not run
    # out; the hypothesis profile runs this under 20 seeds once
    with pytest.MonkeyPatch.context() as patch:
        patch.delenv(frame_pool.WORKERS_LIMIT_ENV, raising=False)
        patch.setattr(os, "cpu_count", lambda: cores)
        patch.setattr(frame_pool, "machine_memory_bytes", lambda: memory)
        pixels = width * height
        workers = frame_pool.default_workers(pixels, table=table)
        most = max(1, cores - frame_pool.FREE_CORES)
        assert 1 <= workers <= most
        share = frame_pool.memory_budget(memory)
        if workers > 1:
            assert frame_pool.pool_bytes(pixels, workers, table) <= share
        if workers < most:
            assert frame_pool.pool_bytes(pixels, workers + 1, table) > share
        # the whole job holds its pooled stages and the measure's process of its own besides
        assert frame_pool.job_bytes(pixels, workers, table) >= frame_pool.pool_bytes(pixels, workers, table)
        # the noise table's restore, the heavier, never takes more workers than a clip's without
        assert frame_pool.default_workers(pixels, table=True) <= frame_pool.default_workers(pixels, table=False)
        # a larger frame never takes more workers, nor less memory
        assert frame_pool.default_workers(pixels * larger, table=table) <= workers
        patch.setattr(frame_pool, "machine_memory_bytes", lambda: memory * larger)
        assert frame_pool.default_workers(pixels, table=table) >= workers


def physical(page: int, pages: int):
    names = {"SC_PAGE_SIZE": page, "SC_PHYS_PAGES": pages}

    def sysconf(name: str) -> int:
        if name not in names:
            raise ValueError(name)
        return names[name]

    return sysconf


def no_sysconf(name: str) -> int:
    raise ValueError(name)


def test_the_machines_memory_is_its_physical_memory(monkeypatch: pytest.MonkeyPatch, tmp_path) -> None:
    monkeypatch.setattr(os, "sysconf", physical(16384, 4194304))
    monkeypatch.setattr(frame_pool, "CGROUP_MEMORY_LIMITS", (tmp_path / "none" / "memory.max",))
    assert frame_pool.machine_memory_bytes() == 64 * GIB


@pytest.mark.parametrize("written,expected", [("max\n", 64 * GIB), ("8589934592\n", 8 * GIB),
                                              ("9223372036854771712\n", 64 * GIB), ("", 64 * GIB), ("-1", 64 * GIB),
                                              ("0", 64 * GIB), ("eight", 64 * GIB)])
def test_a_containers_lower_memory_limit_is_the_machines_memory(monkeypatch: pytest.MonkeyPatch, tmp_path, written,
                                                                expected) -> None:
    # cgroup v2 writes "max" where there is no limit, v1 a number past any machine's memory
    limit = tmp_path / "memory.max"
    limit.write_text(written)
    monkeypatch.setattr(os, "sysconf", physical(16384, 4194304))
    monkeypatch.setattr(frame_pool, "CGROUP_MEMORY_LIMITS", (tmp_path / "none", limit))
    assert frame_pool.machine_memory_bytes() == expected


def test_where_the_system_reports_no_memory_a_containers_limit_still_counts(monkeypatch: pytest.MonkeyPatch,
                                                                            tmp_path) -> None:
    limit = tmp_path / "memory.max"
    limit.write_text("4294967296\n")
    monkeypatch.setattr(os, "sysconf", no_sysconf)
    monkeypatch.setattr(frame_pool, "CGROUP_MEMORY_LIMITS", (limit,))
    assert frame_pool.machine_memory_bytes() == 4 * GIB
    monkeypatch.setattr(frame_pool, "CGROUP_MEMORY_LIMITS", (tmp_path / "none",))
    assert frame_pool.machine_memory_bytes() is None
    monkeypatch.setattr(os, "sysconf", physical(16384, 0))
    assert frame_pool.machine_memory_bytes() is None


@pytest.mark.parametrize("cores,expected", [(None, 1), (1, 1), (2, 1), (3, 1), (4, 2), (18, 9)])
def test_the_encoders_threads_are_half_the_cores_whatever_the_pool(monkeypatch: pytest.MonkeyPatch, cores, expected) -> None:
    # clip-workers-one: x264's bytes depend on its threads (the public clip's playback copy another at 6, 9 and 16
    # threads, .lanetools/speed/workers.log), so the copy's encoder keeps the threads it had when the pool was half
    # the cores, under the same limit, while the pool takes the cores less two
    monkeypatch.delenv(frame_pool.WORKERS_LIMIT_ENV, raising=False)
    monkeypatch.setattr(os, "cpu_count", lambda: cores)
    assert frame_pool.encoder_threads() == expected
    monkeypatch.setenv(frame_pool.WORKERS_LIMIT_ENV, "2")
    assert frame_pool.encoder_threads() == min(expected, 2)


def test_every_numeric_constant_of_the_pool_names_its_source() -> None:
    constants = numeric_constants(frame_pool)
    assert constants
    assert [f"{line} {name}" for name, line, comment in constants if not any(m in comment for m in SOURCE_MARKERS)] == []


def test_the_pools_size_can_be_held_under_the_default_and_never_above_it(machine, monkeypatch: pytest.MonkeyPatch) -> None:
    # Agents' test runs stay within two processes (restore-7); the product sets nothing and takes the cores less two
    machine(18, None)
    monkeypatch.setenv(frame_pool.WORKERS_LIMIT_ENV, "2")
    assert frame_pool.default_workers(PUBLIC_FRAME) == 2
    monkeypatch.setenv(frame_pool.WORKERS_LIMIT_ENV, "40")
    assert frame_pool.default_workers(PUBLIC_FRAME) == 16
    for refused in ("0", "-1", "two", ""):
        monkeypatch.setenv(frame_pool.WORKERS_LIMIT_ENV, refused)
        assert frame_pool.default_workers(PUBLIC_FRAME) == 16
    monkeypatch.delenv(frame_pool.WORKERS_LIMIT_ENV)
    assert frame_pool.default_workers(PUBLIC_FRAME) == 16


def test_the_limit_holds_under_the_memory_bound_and_never_lifts_it(machine, monkeypatch: pytest.MonkeyPatch) -> None:
    machine(18, 8 * GIB)
    bound = frame_pool.default_workers(3840 * 2160)
    assert 1 <= bound < 16
    monkeypatch.setenv(frame_pool.WORKERS_LIMIT_ENV, "1")
    assert frame_pool.default_workers(3840 * 2160) == 1
    monkeypatch.setenv(frame_pool.WORKERS_LIMIT_ENV, "40")
    assert frame_pool.default_workers(3840 * 2160) == bound


def _pool_in_a_daemon(out) -> None:
    try:
        with frame_pool.FramePool(square_own, workers=2) as pool:
            out.send(("ok", list(pool.map(frame_pool.runs(iter(range(6)), run_frames=2, window=0)))))
    except BaseException as error:  # noqa: BLE001 - the parent reads what the child met
        out.send(("refused", type(error).__name__))


def test_a_pool_runs_inside_a_daemonic_child_as_the_jobs_media_child_is() -> None:
    # services/science/bounded_worker.py starts the job's child as a daemon, which multiprocessing forbids to start
    # children of its own
    context = multiprocessing.get_context("spawn")
    parent, child_end = context.Pipe()
    process = context.Process(target=_pool_in_a_daemon, args=(child_end,), daemon=True)
    process.start()
    try:
        assert parent.poll(60), "the child did not answer"
        assert parent.recv() == ("ok", [0, 1, 4, 9, 16, 25])
    finally:
        process.join(30)
        if process.is_alive():
            process.kill()
