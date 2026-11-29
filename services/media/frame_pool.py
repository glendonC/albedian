"""The bounded pool a clip's frames run in (spec restoration-for-every-upload, design section 10, "Frames in a pool of
worker processes"; REQ-RST-7.7, 8.9).

The job's child decodes the clip once, in order, and cuts it into runs of consecutive frames, each with the
neighbours either side that its window needs. A pool of worker processes does the work between decode and encode for
one run at a time each; no more runs are handed out than there are workers, so memory does not grow with the clip,
and the results come back in frame order for the one encoder. The workers are started with `spawn`, so none inherits
the child's threads, and they stay in the child's process group, so a cancel or the time bound that stops the child's
group stops them (the upload jobs spec, design 3.3). Each worker reports its own peak resident size.
"""

from __future__ import annotations

import multiprocessing
import os
from collections import deque
from concurrent.futures import Future, ProcessPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Iterator, Optional, Sequence

from services.media import clip_io, temporal

# Runs of 8 frames [proposed: design section 10, "runs of 8 frames"]
RUN_FRAMES = 8
# The neighbours either side a run carries: the temporal window's own
WINDOW_FRAMES = temporal.WINDOW_FRAMES
# The default pool is the machine's cores less this many, and at least one worker, so the app and the machine keep
# two [decided by the lead at the 16:24 stamp of 27 Nov, clip-workers-one, only as the stored files stay the same; it was
# half the cores, design section 10]
FREE_CORES = 2
# The playback copy's encoder keeps the machine's cores divided by this, and at least one thread: x264's bytes depend
# on its threads, and these are the threads it had when the pool was half the cores [tested: clip-workers-one, the
# public clip's copy another SHA-256 at 6, 9 and 16 threads, its stored file the same]
ENCODER_CORE_SHARE = 2
# The name of the environment variable that holds the pool under its default [decided 2026-11-11 in design section
# 10: the limit of two processes is for agents' test runs; the product sets nothing]
WORKERS_LIMIT_ENV = "ALBEDIAN_MEDIA_WORKERS"
# Each worker's maths libraries run on one thread: a library that threads each worker (OpenBLAS on Linux) would ask
# for workers times cores [decided 2026-11-25 by the lead, pool-threads-one: on the public clip at the default pool the
# cap at one was no slower than none and the stored file and records identical to the byte; numpy on this laptop's
# Accelerate threads none of these calls, so it is a guard]. Set for the workers as they start, never for the caller.
INNER_THREAD_VARIABLES = ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "VECLIB_MAXIMUM_THREADS",
                          "NUMEXPR_NUM_THREADS")
INNER_THREADS = "1"  # [decided 2026-11-25 by the lead, pool-threads-one]
# How often the pool reads its counters while it waits for a run's results [proposed: a person sees a row move about
# every second; the public clip's frames take 3 to 6 s each in a worker, so 6 workers finish one about every second]
COUNT_POLL_SEC = 0.5


@dataclass(frozen=True)
class Footprint:
    """The most resident memory one process holds in one stage of a clip's job: a base and so many bytes for each
    pixel of the clip's frame (its width times its height)."""

    base_bytes: int
    bytes_per_pixel: int

    def at(self, frame_pixels: int) -> int:
        return self.base_bytes + self.bytes_per_pixel * frame_pixels


# The job's stages that hold other processes beside its own, each with the most its own process and each of the
# others hold, and how many others there are (None: the stage's pool's workers), by whether the clip's measure found a
# noise table (its restore is the heavier) [tested: clip-workers-memory-one and clip-measure-memory-one, each
# process's own peak (ru_maxrss) on cuts of 24 frames of the public clip at 1920x1080 to 8192x4352, 8 and 10 bit,
# 4:2:0 and 4:4:4, at pools of 1 and 2, and on the same with ffmpeg's noise at 1920x1080 and 3840x2160, which take the
# table's path: each line the one through the smallest frame's peak and the steepest rise to any larger frame's, or
# through nothing and the most bytes a pixel any took where that one starts under nothing, so every measure lies on or
# under it. The job's own process and the measure's were measured at 1920x1080 and 3840x2160 with the measure in its
# own process; with a table the measure's stands on the job's own peak of the same cuts before it was [inference: the
# measure's process does what the job's own did then, less the decode]]. The job's own process is held at its peak
# throughout; the write and the check hold it and ffmpeg alone, under the pool's stage.
STAGE_FOOTPRINTS = {
    True: (("stars", Footprint(base_bytes=0, bytes_per_pixel=449), Footprint(base_bytes=117_639_168, bytes_per_pixel=110), None),
           ("measure", Footprint(base_bytes=0, bytes_per_pixel=449), Footprint(base_bytes=1_448_856_576, bytes_per_pixel=1333), 1),
           ("pool", Footprint(base_bytes=0, bytes_per_pixel=449), Footprint(base_bytes=751_993_856, bytes_per_pixel=1143), None)),
    False: (("stars", Footprint(base_bytes=0, bytes_per_pixel=449), Footprint(base_bytes=117_639_168, bytes_per_pixel=110), None),
            ("measure", Footprint(base_bytes=0, bytes_per_pixel=449), Footprint(base_bytes=1_448_856_576, bytes_per_pixel=1333), 1),
            ("pool", Footprint(base_bytes=0, bytes_per_pixel=449), Footprint(base_bytes=0, bytes_per_pixel=937), None)),
}
# The share of the machine's memory one clip's job may hold, its own process and its workers together [proposed:
# clip-workers-memory-one; the other half is left to the system, the browser and the app's other processes]
MEMORY_SHARE = 0.5
# Where a Linux control group states the memory its processes may hold: cgroup v2's file, then v1's [verified: the
# kernel's cgroup-v2 and cgroup-v1 memory controller documentation]
CGROUP_MEMORY_LIMITS = (Path("/sys/fs/cgroup/memory.max"), Path("/sys/fs/cgroup/memory/memory.limit_in_bytes"))

# In a worker: the counters its pool shares with it, by stage (clip-speed-one); none outside a pool that counts
_COUNTERS: dict = {}


def _count_into(counters: dict) -> None:
    global _COUNTERS
    _COUNTERS = counters


def frame_done(stage: str) -> None:
    """In a worker: one more frame of `stage` finished, counted at once in the counter its pool shares, so the job
    reports it while the worker's run goes on; outside a pool that counts `stage`, nothing."""
    counter = _COUNTERS.get(stage)
    if counter is not None:
        with counter.get_lock():
            counter.value += 1


@dataclass(frozen=True)
class Run:
    """Consecutive frames `first` to `first + count - 1`, with `before` neighbours ahead of them and the neighbours after
    them that the clip has, up to the window, all in `frames`."""

    first: int
    before: int
    count: int
    frames: tuple[Any, ...]

    def own(self) -> tuple[Any, ...]:
        """The run's own frames, without its neighbours."""
        return self.frames[self.before:self.before + self.count]


def held_frames(*, run_frames: int = RUN_FRAMES, window: int = WINDOW_FRAMES) -> int:
    """The most frames `runs` holds at once: one run and the window either side."""
    return run_frames + 2 * window


def runs(frames: Iterable[Any], *, run_frames: int = RUN_FRAMES, window: int = WINDOW_FRAMES) -> Iterator[Run]:
    """The clip's frames cut into runs of `run_frames`, the last one shorter, each carrying up to `window` neighbours
    either side. A frame is read only when a run needs it, so at most `held_frames` are held."""
    if run_frames < 1 or window < 0:
        raise ValueError("a run holds one frame or more and a window is not negative")
    source = iter(frames)
    held: deque[Any] = deque()
    base = 0  # the index of held[0]
    read = 0  # how many frames have been read
    ended = False
    first = 0
    while True:
        # Every frame up to this run's last neighbour, or the clip's end
        while not ended and read < first + run_frames + window:
            try:
                held.append(next(source))
            except StopIteration:
                ended = True
                break
            read += 1
        if read <= first:
            return
        count = min(run_frames, read - first)
        start = max(0, first - window)
        while base < start:
            held.popleft()
            base += 1
        end = min(read, first + count + window)
        yield Run(first, first - start, count, tuple(held[k - base] for k in range(start, end)))
        first += count


def encoder_threads() -> int:
    """The playback copy's encoder threads: the machine's cores over ENCODER_CORE_SHARE, and at least one; fewer where
    WORKERS_LIMIT_ENV holds a smaller whole number above 0, as the pool, never more. Its own, so the copy's bytes do
    not move with the pool's size."""
    threads = max(1, (os.cpu_count() or 1) // ENCODER_CORE_SHARE)
    limit = os.environ.get(WORKERS_LIMIT_ENV, "")
    if limit.isdigit() and int(limit) >= 1:
        return min(threads, int(limit))
    return threads


def machine_memory_bytes() -> Optional[int]:
    """The memory this machine gives the app, in bytes: its physical memory, or the limit of the Linux control group the
    app runs in where one of CGROUP_MEMORY_LIMITS holds a smaller whole number (a container's); None where the system
    reports neither."""
    try:
        physical: Optional[int] = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except (ValueError, OSError, AttributeError):
        physical = None
    known = [physical] if physical is not None and physical > 0 else []
    for path in CGROUP_MEMORY_LIMITS:
        try:
            text = path.read_text(encoding="ascii").strip()
        except (OSError, UnicodeDecodeError):
            continue
        # cgroup v2 writes "max" for no limit; v1 a number past any machine's memory
        if text.isdigit() and int(text) > 0:
            known.append(int(text))
    return min(known) if known else None


def pool_bytes(frame_pixels: int, workers: int, table: bool = True) -> int:
    """The most memory a clip's job holds at `frame_pixels` (a frame's width times its height) in the stages whose
    pool has `workers`, on the noise table's path or not (`table`): its own process and each worker."""
    return max(own.at(frame_pixels) + workers * other.at(frame_pixels)
               for _stage, own, other, count in STAGE_FOOTPRINTS[table] if count is None)


def job_bytes(frame_pixels: int, workers: int, table: bool = True) -> int:
    """The most memory a clip's job holds at `frame_pixels` with a pool of `workers` on the path `table` names: over
    all its stages (STAGE_FOOTPRINTS), the measure's process of its own among them, whatever the pool's size."""
    return max(own.at(frame_pixels) + (workers if count is None else count) * other.at(frame_pixels)
               for _stage, own, other, count in STAGE_FOOTPRINTS[table])


def memory_budget(memory_bytes: int) -> int:
    """The bytes one clip's job may hold on a machine that gives the app `memory_bytes`: MEMORY_SHARE of it."""
    return int(memory_bytes * MEMORY_SHARE)


def memory_workers(frame_pixels: int, memory_bytes: int, table: bool = True) -> int:
    """The most workers whose pooled stages (`pool_bytes`) fit in `memory_budget(memory_bytes)` at `frame_pixels` on
    the path `table` names, and at least one: where not even one fits, the job still runs, one frame's run at a time.
    A stage of a set number of processes (the measure's one) is the same whatever the pool, so it bounds nothing."""
    budget = memory_budget(memory_bytes)
    return max(1, min((budget - own.at(frame_pixels)) // other.at(frame_pixels)
                      for _stage, own, other, count in STAGE_FOOTPRINTS[table] if count is None))


def default_workers(frame_pixels: int, table: bool = True) -> int:
    """The pool for a clip whose frames hold `frame_pixels` (width times height): the machine's cores less FREE_CORES,
    no more than `memory_workers` allows on the machine's memory where it is known, and at least one; fewer where
    WORKERS_LIMIT_ENV holds a smaller whole number above 0 (agents' test runs, which stay within two processes),
    never more. `table`: whether the clip's measure found a noise table; until the measure has said, the heavier."""
    if frame_pixels < 1:
        raise ValueError("a frame holds one pixel or more")
    workers = max(1, (os.cpu_count() or 1) - FREE_CORES)
    memory = machine_memory_bytes()
    if memory is not None:
        workers = min(workers, memory_workers(frame_pixels, memory, table))
    limit = os.environ.get(WORKERS_LIMIT_ENV, "")
    if limit.isdigit() and int(limit) >= 1:
        return min(workers, int(limit))
    return workers


def _measured(work: Callable[[Run], Sequence[Any]], run: Run) -> tuple[list[Any], int]:
    """A worker's turn: the run's results, and the worker's own peak resident size so far."""
    results = list(work(run))
    return results, clip_io.peak_memory().self_bytes


class FramePool:
    """`with FramePool(work, workers=n) as pool: for result in pool.map(runs(...)): ...`. `work` is a module-level
    function of one run, returning one result per frame of the run's own. At most `workers` runs are in the pool at
    once; results come in frame order; a failure in any run ends the pool and reaches the caller."""

    def __init__(self, work: Callable[[Run], Sequence[Any]], *, workers: int, counted: Sequence[str] = (),
                 on_count: Optional[Callable[[str, int], None]] = None) -> None:
        if workers < 1:
            raise ValueError("a pool has one worker or more")
        self._work = work
        self._workers = workers
        # The stages its workers count with `frame_done`, and the caller told of each rise, one frame at a time
        self._counted = tuple(counted)
        self._on_count = on_count
        self._counters: dict = {}
        self._reported: dict = {}
        self._executor: Optional[ProcessPoolExecutor] = None
        self._worker_pids: set[int] = set()
        self._callers_threads: dict[str, Optional[str]] = {}
        # The largest peak resident size any worker reported, in bytes
        self.worker_peak_bytes = 0

    def __enter__(self) -> "FramePool":
        # The job's media child is a daemonic process (services/science/bounded_worker.py), which multiprocessing
        # forbids to start children. It clears its own flag here; its parent's view of it is unchanged, so the parent
        # still ends it at its own exit, and a stop of the child's group still ends these workers with it
        # [tested: .lanetools/restore7_daemon_pool.py, tests/media/test_frame_pool.py]
        current = multiprocessing.current_process()
        if current.daemon:
            current.daemon = False
        # The workers start with `spawn` from this process's environment, so the cap is set here for the pool's life
        # (a worker may start late) and the caller's own values come back at its end
        self._callers_threads = {name: os.environ.get(name) for name in INNER_THREAD_VARIABLES}
        os.environ.update({name: INNER_THREADS for name in INNER_THREAD_VARIABLES})
        context = multiprocessing.get_context("spawn")
        self._counters = {stage: context.Value("q", 0) for stage in self._counted}
        self._reported = {stage: 0 for stage in self._counted}
        if self._counters:
            self._executor = ProcessPoolExecutor(max_workers=self._workers, mp_context=context, initializer=_count_into,
                                                 initargs=(self._counters,))
        else:
            self._executor = ProcessPoolExecutor(max_workers=self._workers, mp_context=context)
        return self

    def __exit__(self, *_exc: object) -> None:
        if self._executor is not None:
            self._note_workers()
            self._executor.shutdown(wait=True, cancel_futures=True)
            self._executor = None
        for name, value in self._callers_threads.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value
        self._callers_threads = {}

    def _note_workers(self) -> None:
        """Keep the process ids of the executor's workers, read before it shuts down. CPython's
        ProcessPoolExecutor holds them in `_processes`, process id to process [verified: CPython 3.12 and 3.14,
        Lib/concurrent/futures/process.py]."""
        processes = getattr(self._executor, "_processes", None) or {}
        self._worker_pids.update(int(pid) for pid in processes)

    def _report(self) -> None:
        """Each counted stage's rise since the last read, told to the caller one frame at a time."""
        for stage, counter in self._counters.items():
            value = counter.value
            while self._reported[stage] < value:
                self._reported[stage] += 1
                if self._on_count is not None:
                    self._on_count(stage, self._reported[stage])

    def _results(self, future: Future) -> tuple[list[Any], int]:
        """A run's results, the counters read while they are awaited and once more after: a worker counts a frame
        before it returns, so every frame of the run is reported before its results are handed back."""
        if not self._counters:
            return future.result()
        while True:
            try:
                out = future.result(timeout=COUNT_POLL_SEC)
            except FutureTimeout:
                self._report()
                continue
            self._report()
            return out

    @property
    def worker_pids(self) -> frozenset[int]:
        """Every worker process this pool started, by process id."""
        return frozenset(self._worker_pids)

    def map(self, source: Iterable[Run]) -> Iterator[Any]:
        if self._executor is None:
            raise RuntimeError("the pool is used inside its with block")
        executor = self._executor
        pending: deque[Future] = deque()
        upcoming = iter(source)

        def hand_out() -> None:
            for run in upcoming:
                pending.append(executor.submit(_measured, self._work, run))
                return

        for _ in range(self._workers):
            hand_out()
        while pending:
            results, peak = self._results(pending.popleft())
            self.worker_peak_bytes = max(self.worker_peak_bytes, peak)
            # The next run goes in before these results are handed back, so the pool stays busy meanwhile
            hand_out()
            yield from results
