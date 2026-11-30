"""Generic dynamic media discovery service (`services/media/discovery.py`).

Recursively scans `data/uploads/` for any image or video file without hardcoded
filenames, probes container/QuickTime metadata via `ffprobe`, computes content-addressed
SHA-256 digests, links any rendered variants in `apps/web/public/` or `data/artifacts/`,
and computes each item's `ObservationSolution` and Solar System ephemerides.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import signal
import subprocess
from typing import Any

import numpy as np

from services.contracts.ingest import format_utc
from services.media import guarded_call
from services.media.models import compute_file_sha256
from services.science.coherent_stack import integrate_wcs_coherent_star_trajectories
from services.science.ephemeris import compute_solar_system_ephemerides, require_ephemeris_range
from services.science.horizon_solver import solve_horizon_and_beacon_pose
from services.science.optical_flow import compute_video_pose_trajectory
# The moment of a frame that many seconds into a clip that starts at a UTC instant (normalize_creation_utc's form)
from services.science.predicted_sky import frame_moment as _moment_plus
from services.science.radiometry import predict_sky_brightness
from services.science.wcs_models import ObservationSolution

SUPPORTED_MEDIA_EXTENSIONS = {".mov", ".mp4", ".m4v", ".png", ".jpg", ".jpeg"}
ISO6709_PATTERN = re.compile(r"([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)(?:([+-]\d+(?:\.\d+)?))?")
# ffmpeg's showinfo filter logs each frame it passes with ffmpeg's own timestamp for it
SHOWINFO_PTS_TIME = re.compile(r"\bpts_time:\s*(-?\d+(?:\.\d+)?)")
# and the size of that frame as it reached the filter
SHOWINFO_SIZE = re.compile(r"\bs:(\d+)x(\d+)\b")
# Under -loglevel level+info ffmpeg tags each line with its level; these are its error lines
FFMPEG_ERROR_TAG = re.compile(r"\[(?:error|fatal|panic)\] ")

_DISCOVERY_CACHE: dict[str, dict[str, Any]] = {}
# How long discovery waits on one ffprobe or ffmpeg call before it ends the call: on three of the owner's clips the
# probe took at most 0.08 s and both decodes together at most 1.17 s (load 38); the bound is far above that and far
# below CI's 20 minute job limit [proposed]
CHILD_TIME_LIMIT_SEC = 120.0
class ToolNotStarted(RuntimeError):
    """ffprobe or ffmpeg could not be started: not on the path, or not runnable. The message is the reason a person
    reads [proposed: its wording is for the UIUX work]. Never kept in the cache: the next discovery tries again."""


class ToolDidNotFinish(RuntimeError):
    """The call gave no answer of its tool's: the tool was ended by a signal, the call was ended before the tool
    finished (a caller gave up on it, or its guard was ended from outside), or the guard could not run. The message
    names which. Never kept in the cache: the next discovery tries again."""


# The calls discovery has running, by their guard's id, so that a caller that gives up can stop them all
_CALLS = guarded_call.RunningCalls()
_RUNNING = _CALLS.calls
_RUNNING_LOCK = _CALLS.lock


def abandon_running_children() -> int:
    """Stop every call discovery has running (guarded_call.GuardedCall.stop: its guard ends its group, no id is
    signalled); each such call then raises ToolDidNotFinish. For a caller that gives up on discovery, as the tests'
    helper does. Returns how many calls were running."""
    return _CALLS.stop_all()


def _signal_name(number: int) -> str:
    try:
        return signal.Signals(number).name
    except ValueError:
        return f"signal {number}"


def _run_child(command: list[str], *, timeout: float) -> subprocess.CompletedProcess:
    """Run one ffprobe or ffmpeg call to its end under its guard (services/media/guarded_call.py, which says how and
    what it does not cover), waiting on it at most `timeout` seconds (each call site passes CHILD_TIME_LIMIT_SEC; there
    is no default); its input is the null device. Only the tool's own exit comes back, as a CompletedProcess with its
    status. Every other end raises, and its message names it [proposed: the wording is for the UIUX work]:
    subprocess.TimeoutExpired when the time limit passed; ToolNotStarted when the tool is not on the path or cannot be
    started; ToolDidNotFinish when the tool was ended by a signal, the call was cut short, or the guard could not run
    (an internal error, which names no tool's fault)."""
    name = Path(command[0]).name
    done = guarded_call.run(command, bound_sec=timeout, running=_CALLS)
    end = done.end
    if isinstance(end, guarded_call.Exited):
        return subprocess.CompletedProcess(command, end.status, done.stdout, done.stderr)
    if isinstance(end, guarded_call.BoundPassed):
        raise subprocess.TimeoutExpired(command, timeout, done.stdout, done.stderr)
    if isinstance(end, guarded_call.NotStarted):
        if end.cause is guarded_call.NotStartedCause.NOT_FOUND:
            raise ToolNotStarted(f"{name} was not found on this machine")
        raise ToolNotStarted(f"{name} could not be started")
    if isinstance(end, guarded_call.Signalled):
        raise ToolDidNotFinish(f"{name} was ended by {_signal_name(end.signal_number)} before it answered")
    if isinstance(end, guarded_call.GuardNotStarted):
        raise ToolDidNotFinish(f"an internal error stopped the {name} call before it ran")
    assert isinstance(end, guarded_call.Cut)
    raise ToolDidNotFinish(f"{name} did not finish: the call was ended before it did")


class ProbeTimedOut(RuntimeError):
    """ffprobe did not finish reading the file within CHILD_TIME_LIMIT_SEC; its guard ended its group."""


@dataclass(frozen=True)
class DiscoveredMediaItem:
    """Dynamically discovered source media asset with probed metadata and sky solution."""

    id: str
    filename: str
    relative_path: str
    absolute_path: str
    sha256: str
    media_type: str
    mime_type: str
    width: int
    height: int
    # As ffprobe reports them: None when it gives none (a still has no frame rate)
    duration_sec: float | None
    fps: float | None
    video_codec: str
    has_audio: bool
    audio_codec: str | None
    camera_model: str | None
    location_iso6709: str | None
    observer_lat: float | None
    observer_lon: float | None
    observer_elevation_m: float | None
    captured_at_utc: str | None
    aliases: list[str] = field(default_factory=list)
    variants: dict[str, str] = field(default_factory=dict)
    artifact_report_path: str | None = None
    observation_solution: ObservationSolution | None = None
    ephemerides: list[dict[str, Any]] = field(default_factory=list)
    pose_trajectory: list[dict[str, Any]] = field(default_factory=list)
    # Krisciunas & Schaefer sky brightness predicted at the zenith for the place and the moment of the frame decoded
    # (the capture moment plus the frame's time in the clip), like the ephemerides and the solution
    predicted_sky_brightness: dict[str, Any] = field(default_factory=dict)
    coherent_star_audit: list[dict[str, Any]] = field(default_factory=list)
    # ffmpeg's reason when no frame could be decoded: the item then has no pose, trajectory or coherent audit
    decode_error: str | None = None
    # Why a capture moment got no ephemerides and no pose: outside the ephemeris' 1800 to 2050
    ephemeris_error: str | None = None

    def to_contract_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "filename": self.filename,
            "relativePath": self.relative_path,
            "sha256": self.sha256,
            "mediaType": self.media_type,
            "mimeType": self.mime_type,
            "width": int(self.width),
            "height": int(self.height),
            "videoCodec": self.video_codec,
            "hasAudio": bool(self.has_audio),
            "audioCodec": self.audio_codec,
            "cameraModel": self.camera_model,
            "locationIso6709": self.location_iso6709,
            "observerLocation": (
                {
                    "latDeg": float(self.observer_lat),
                    "lonDeg": float(self.observer_lon),
                    "elevationM": (
                        float(self.observer_elevation_m)
                        if self.observer_elevation_m is not None
                        else None
                    ),
                }
                if self.observer_lat is not None and self.observer_lon is not None
                else None
            ),
            "capturedAtUTC": self.captured_at_utc,
            "aliases": list(self.aliases),
            "variants": dict(self.variants),
            "artifactReportPath": self.artifact_report_path,
            "observationSolution": (
                self.observation_solution.to_contract_dict()
                if self.observation_solution is not None
                else None
            ),
            "ephemerides": list(self.ephemerides),
            "poseTrajectory": list(self.pose_trajectory),
            "predictedSkyBrightness": dict(self.predicted_sky_brightness),
            "coherentStarAudit": list(self.coherent_star_audit),
        }
        if self.duration_sec is not None:
            payload["durationSec"] = float(self.duration_sec)
        if self.fps is not None:
            payload["fps"] = float(self.fps)
        if self.decode_error is not None:
            payload["decodeError"] = self.decode_error
        if self.ephemeris_error is not None:
            payload["ephemerisError"] = self.ephemeris_error
        return payload


def parse_iso6709_location(
    raw_iso6709: str | None,
) -> tuple[float, float, float | None] | None:
    """Parse an Apple QuickTime ISO-6709 string (e.g. `+30.1250-040.2500+12.000/`) into (lat, lon, elev).

    Returns None when the file carries no parseable location; elevation is None when absent.
    """
    if not raw_iso6709:
        return None
    match = ISO6709_PATTERN.search(raw_iso6709.strip())
    if not match:
        return None
    lat = float(match.group(1))
    lon = float(match.group(2))
    elev = float(match.group(3)) if match.group(3) is not None else None
    return (lat, lon, elev)


def normalize_creation_utc(raw_date: str | None) -> str | None:
    """Normalize QuickTime creation date into an ISO-8601 UTC timestamp (`...Z`), or None when absent, unparseable, or
    when its instant lies outside the years 1 to 9999 a UTC instant is written in (its offset carries it past an end)."""
    if not raw_date:
        return None
    try:
        cleaned = raw_date.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        dt_utc = dt.astimezone(timezone.utc)
    except (ValueError, OverflowError):
        return None
    # The contract's instant, as ingest's reader of the same tag writes it: four digits for the year, and a fraction of
    # a second kept to the millisecond, the most the instant holds, cut below it (ingest keeps the fraction's first
    # three digits)
    return format_utc(dt_utc)


def _probe_media_metadata(file_path: Path) -> dict[str, Any]:
    """Run `ffprobe` on `file_path` to extract stream geometry, duration, and QuickTime tags."""
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_format",
        "-show_streams",
        "-of",
        "json",
        str(file_path),
    ]
    try:
        proc = _run_child(cmd, timeout=CHILD_TIME_LIMIT_SEC)
    except subprocess.TimeoutExpired:
        # The call's guard has ended its group, and discovery has waited for the guard
        raise ProbeTimedOut(file_path.name) from None
    if proc.returncode != 0:
        return {}
    try:
        return json.loads(proc.stdout.decode("utf-8", errors="replace"))
    except json.JSONDecodeError:
        return {}


class FrameDecodeError(RuntimeError):
    """ffmpeg could not decode a frame of the file; the message is ffmpeg's own."""


class FrameDecodeNotFinal(FrameDecodeError):
    """A decode that gave no answer of ffmpeg's for the file, one a second try may change: out of time, ffmpeg not
    started, ffmpeg ended by a signal, the call cut short, or the guard unable to run. Not kept in the cache, so the
    next discovery tries again. Every other FrameDecodeError is ffmpeg's own answer for these bytes, given by its own
    exit (no frame, no time for a frame, a size not the probed one, a native frame that disagrees), and is kept, as the
    item is, by the file's hash and time."""


class FrameDecodeTimedOut(FrameDecodeNotFinal):
    """ffmpeg did not decode a frame within CHILD_TIME_LIMIT_SEC; its guard ended its group."""


def _decode(command: list[str]) -> subprocess.CompletedProcess:
    """Run one ffmpeg decode within CHILD_TIME_LIMIT_SEC (_run_child), raising FrameDecodeTimedOut when it ran out of
    time and FrameDecodeNotFinal for every other end that is not ffmpeg's own exit (not started, ended by a signal,
    cut short, the guard unable to run), each with the reason _run_child gives, which names that end."""
    try:
        return _run_child(command, timeout=CHILD_TIME_LIMIT_SEC)
    except subprocess.TimeoutExpired:
        raise FrameDecodeTimedOut(f"ffmpeg did not decode a frame within {CHILD_TIME_LIMIT_SEC:g} s") from None
    except (ToolNotStarted, ToolDidNotFinish) as missing:
        raise FrameDecodeNotFinal(str(missing)) from None


def _require_probed_size(log: list[str], width: int, height: int) -> None:
    """Raise FrameDecodeError unless every frame showinfo logged is `width` x `height`, the probed size."""
    for line in log:
        if SHOWINFO_PTS_TIME.search(line) and (size := SHOWINFO_SIZE.search(line)):
            got_w, got_h = int(size.group(1)), int(size.group(2))
            if (got_w, got_h) != (width, height):
                raise FrameDecodeError(
                    f"ffmpeg decoded a {got_w} x {got_h} frame, not the probed {width} x {height}: "
                    "no frame is scaled or reshaped to fit"
                )


def _extract_representative_luma(
    file_path: Path, width: int, height: int
) -> tuple[np.ndarray, list[dict[str, Any]], float]:
    """Decode up to 8 frames (1 fps at up to 480 px wide) to pick the frame with the strongest
    upper-sky signal and compute the 1 fps pose trajectory, then decode that picked frame again at
    its native size in 16-bit gray (`gray16le`) as a 2D float64 luminance array in [0, 1].

    Also returns the selected frame's time in the clip, in seconds from the start of its video stream: ffmpeg's own
    timestamp for that frame (showinfo's pts_time after the fps filter), 0 for a still.

    Raises FrameDecodeError when ffmpeg decodes no frame, gives no time for the frames it decodes, decodes a frame
    whose size is not the probed `width` x `height`, or the native decode does not return that same frame at
    `(height, width)`: nothing stands in for the pixels or for when they were recorded, and no frame is scaled or
    reshaped to fit a size it does not have.

    Both decodes pass `-noautorotate`, so a clip that carries a display rotation is read as it is stored, the
    geometry its probed width and height describe; ffmpeg would otherwise turn it, and a turned frame holds as many
    pixels as the stored one.
    """
    scale_w = min(480, max(64, width))
    scale_h = max(36, int(round(height * (scale_w / float(max(width, 1))))))
    is_vid = file_path.suffix.lower() in {".mov", ".mp4", ".m4v"}
    # showinfo sits ahead of the scale, so it logs each frame at the size ffmpeg decoded it
    vf = ("fps=1,showinfo," if is_vid else "showinfo,") + f"scale={scale_w}:{scale_h}"
    cmd = [
        "ffmpeg",
        "-hide_banner",
        # showinfo logs at the info level; the level tags keep ffmpeg's error lines apart from it
        "-loglevel",
        "level+info",
        "-noautorotate",
        "-i",
        str(file_path),
        "-frames:v",
        "8" if is_vid else "1",
        "-vf",
        vf,
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "pipe:1",
    ]
    proc = _decode(cmd)
    frame_bytes = scale_w * scale_h
    log = proc.stderr.decode("utf-8", errors="replace").splitlines()
    if proc.returncode == 0 and len(proc.stdout) >= frame_bytes:
        n_frames = len(proc.stdout) // frame_bytes
        frame_times = [float(match.group(1)) for line in log if (match := SHOWINFO_PTS_TIME.search(line))]
        if len(frame_times) < n_frames:
            raise FrameDecodeError(
                f"ffmpeg decoded {n_frames} frame(s) but gave a time for {len(frame_times)}: no time for the frames"
            )
        _require_probed_size(log, width, height)
        frames = (
            np.frombuffer(proc.stdout[: n_frames * frame_bytes], dtype=np.uint8)
            .reshape((n_frames, scale_h, scale_w))
            .astype(np.float64)
            / 255.0
        )
        sky_h = max(8, int(scale_h * 0.22))
        best_idx = int(
            np.argmax([float(np.max(f[:sky_h, :]) - np.median(f[:sky_h, :])) for f in frames])
        )
        picked_time = frame_times[best_idx]
        native_vf = (f"fps=1,select=eq(n\\,{best_idx})" if is_vid else f"select=eq(n\\,{best_idx})") + ",showinfo"
        native_proc = _decode(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "level+info",
                "-noautorotate",
                "-i",
                str(file_path),
                "-frames:v",
                "1",
                "-vf",
                native_vf,
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray16le",
                "pipe:1",
            ]
        )
        native_bytes = width * height * 2
        native_log = native_proc.stderr.decode("utf-8", errors="replace").splitlines()
        if native_proc.returncode != 0 or len(native_proc.stdout) != native_bytes:
            native_errors = [
                FFMPEG_ERROR_TAG.sub("", line, count=1).strip()
                for line in native_log
                if FFMPEG_ERROR_TAG.search(line)
            ]
            raise FrameDecodeError(
                native_errors[0]
                if native_errors
                else (
                    f"ffmpeg returned {len(native_proc.stdout)} bytes, expected one "
                    f"{width} x {height} gray16le frame ({native_bytes} bytes)"
                )
            )
        native_times = [float(match.group(1)) for line in native_log if (match := SHOWINFO_PTS_TIME.search(line))]
        if native_times != [picked_time]:
            raise FrameDecodeError(
                f"native decode of frame {best_idx} gave time {native_times}, expected [{picked_time}]"
            )
        rep_luma = (
            np.frombuffer(native_proc.stdout, dtype="<u2")
            .reshape((height, width))
            .astype(np.float64)
            / 65535.0
        )

        raw_traj = compute_video_pose_trajectory(list(frames), fps=1.0)
        sx = float(width) / float(max(scale_w, 1))
        sy = float(height) / float(max(scale_h, 1))
        scaled_traj = [
            {
                **step,
                "duPx": round(float(step["duPx"]) * sx, 3),
                "dvPx": round(float(step["dvPx"]) * sy, 3),
            }
            for step in raw_traj
        ]
        return rep_luma, scaled_traj, picked_time
    # ffmpeg's first error line, without its level tag, as it reads under -v error
    errors = [FFMPEG_ERROR_TAG.sub("", line, count=1).strip() for line in log if FFMPEG_ERROR_TAG.search(line)]
    raise FrameDecodeError(
        errors[0] if errors else f"ffmpeg returned {len(proc.stdout)} bytes, less than one {scale_w} x {scale_h} frame"
    )


def _discover_matching_variants(
    primary_path: Path,
    aliases: list[str],
    sha256: str,
    public_dir: Path,
    artifacts_dir: Path,
) -> tuple[dict[str, str], str | None]:
    """Match pre-rendered web variants in `public_dir` and experiment reports in `artifacts_dir`."""
    variants: dict[str, str] = {}
    candidate_names = [primary_path.stem] + [Path(a).stem for a in aliases]
    tokens: set[str] = set()
    for name in candidate_names:
        tokens.add(name.lower())
        for num_match in re.findall(r"\d{3,}", name):
            tokens.add(num_match)

    if public_dir.exists():
        for pub_file in sorted(public_dir.rglob("*")):
            if not pub_file.is_file():
                continue
            stem_lower = pub_file.stem.lower()
            ext_lower = pub_file.suffix.lower()
            if ext_lower not in {".mp4", ".png", ".jpg", ".jpeg"}:
                continue
            stem_parts = set(re.split(r"[_-]", stem_lower))
            if any(
                tok in stem_parts or stem_lower.startswith(f"{tok}_") or stem_lower == tok
                for tok in tokens
            ):
                rel_web = "/" + pub_file.relative_to(public_dir).as_posix()
                suffix_tag = stem_lower.split("_")[-1] if "_" in stem_lower else "default"
                key = f"{suffix_tag}_{ext_lower.lstrip('.')}"
                variants[key] = rel_web

    artifact_report_path: str | None = None
    sha_prefix = sha256[:10]
    if artifacts_dir.exists():
        for art_dir in sorted(artifacts_dir.iterdir()):
            if not art_dir.is_dir():
                continue
            if sha_prefix in art_dir.name or any(
                art_dir.name.lower().startswith(c.lower()) for c in candidate_names
            ):
                report_file = art_dir / "experiment_report.json"
                if report_file.exists():
                    artifact_report_path = report_file.relative_to(artifacts_dir).as_posix()
                    break

    return variants, artifact_report_path


def discover_uploaded_media(
    uploads_dir: str | Path = "data/uploads",
    public_dir: str | Path = "apps/web/public",
    artifacts_dir: str | Path = "data/artifacts",
) -> list[DiscoveredMediaItem]:
    """The items `discover_uploaded_media_report` finds; files it could not read are left out."""
    return discover_uploaded_media_report(uploads_dir, public_dir, artifacts_dir)[0]


def discover_uploaded_media_report(
    uploads_dir: str | Path = "data/uploads",
    public_dir: str | Path = "apps/web/public",
    artifacts_dir: str | Path = "data/artifacts",
) -> tuple[list[DiscoveredMediaItem], list[dict[str, str]]]:
    """Recursively scan `uploads_dir` for all image/video files, deduplicate by content
    SHA-256, probe metadata via `ffprobe`, link rendered variants, and compute sky solutions.

    Returns the items and the files skipped, each with the reason: a file ffprobe cannot read, or that has no
    picture size, is never listed with a size, rate or duration it does not have.
    """
    up_root = Path(uploads_dir)
    pub_root = Path(public_dir)
    art_root = Path(artifacts_dir)

    if not up_root.exists():
        return [], []

    files_by_sha: dict[str, list[Path]] = {}
    for file_path in sorted(up_root.rglob("*")):
        if not file_path.is_file():
            continue
        if file_path.suffix.lower() not in SUPPORTED_MEDIA_EXTENSIONS:
            continue
        digest = compute_file_sha256(file_path)
        files_by_sha.setdefault(digest, []).append(file_path)

    discovered_items: list[DiscoveredMediaItem] = []
    skipped: list[dict[str, str]] = []

    for sha256, paths in files_by_sha.items():
        # Prefer human-readable kebab-case filenames without spaces/underscores as primary
        paths_sorted = sorted(
            paths,
            key=lambda p: (
                "_" in p.stem,
                p.suffix.isupper(),
                len(p.name),
                p.name,
            ),
        )
        primary = paths_sorted[0]
        aliases = [p.name for p in paths_sorted[1:]]

        cache_key = f"{sha256}:{primary.stat().st_mtime_ns}"
        if cache_key in _DISCOVERY_CACHE:
            discovered_items.append(_DISCOVERY_CACHE[cache_key]["item"])
            continue

        try:
            probe = _probe_media_metadata(primary)
        except ProbeTimedOut:
            skipped.append({"filename": primary.name,
                            "reason": f"ffprobe did not finish reading the file within {CHILD_TIME_LIMIT_SEC:g} s"})
            continue
        except (ToolNotStarted, ToolDidNotFinish) as missing:
            skipped.append({"filename": primary.name, "reason": str(missing)})
            continue
        if not probe:
            # UIUX-enginewords-READY.md section 7, as the upload refusal says it (probe-words-two)
            skipped.append({"filename": primary.name, "reason": "The file could not be read; it may be cut short or damaged."})
            continue
        streams = probe.get("streams", [])
        fmt = probe.get("format", {})
        tags = fmt.get("tags", {}) or {}

        video_stream = next(
            (s for s in streams if s.get("codec_type") == "video"),
            {},
        )
        audio_stream = next(
            (s for s in streams if s.get("codec_type") == "audio"),
            None,
        )

        if not video_stream.get("width") or not video_stream.get("height"):
            # UIUX-enginewords-READY.md section 9 for sound and no picture, else section 7, as the upload says them
            reason = ("The file holds only sound, so there is no sky to show." if not video_stream and audio_stream is not None
                      else "The file could not be read; it may be cut short or damaged.")
            skipped.append({"filename": primary.name, "reason": reason})
            continue
        width = int(video_stream["width"])
        height = int(video_stream["height"])
        video_codec = str(video_stream.get("codec_name") or "unknown")

        ext = primary.suffix.lower()
        is_image = ext in {".png", ".jpg", ".jpeg"}
        # Only what ffprobe reports: a still spans no time and has no frame rate (ffprobe's image default is not one)
        raw_duration = fmt.get("duration") or video_stream.get("duration")
        duration_sec: float | None = 0.0 if is_image else (float(raw_duration) if raw_duration not in (None, "N/A") else None)
        fps: float | None = None
        num_s, _, den_s = str(video_stream.get("r_frame_rate") or "").partition("/")
        if not is_image and num_s and float(num_s) > 0.0 and float(den_s or 1.0) > 0.0:
            fps = float(num_s) / float(den_s or 1.0)
        media_type = "image" if is_image else "video"
        mime_type = (
            f"image/{'jpeg' if ext in {'.jpg', '.jpeg'} else 'png'}"
            if is_image
            else ("video/quicktime" if ext == ".mov" else "video/mp4")
        )

        raw_iso6709 = (
            tags.get("com.apple.quicktime.location.ISO6709")
            or tags.get("location")
        )
        location = parse_iso6709_location(raw_iso6709)
        lat_deg, lon_deg, elev_m = location if location is not None else (None, None, None)

        # The moment the clip was recorded is QuickTime's com.apple.quicktime.creationdate. Its creation_time is the
        # file's own time, which may be when the file was written or exported: no capture moment, so a file with
        # only that gets no ephemerides, pose or sky prediction, and discovery reports no file time
        captured_at_utc = normalize_creation_utc(tags.get("com.apple.quicktime.creationdate"))
        camera_model = (
            tags.get("com.apple.quicktime.model")
            or tags.get("model")
        )

        variants, artifact_report_path = _discover_matching_variants(
            primary, aliases, sha256, pub_root, art_root
        )

        # Named by its content, as ingest names an upload: a file name can carry a place and a local time
        asset_id = f"src_{sha256[:16]}"
        solution_id = f"sol-{sha256[:10]}"

        # The representative frame comes from the original file only: a rendered variant never stands in for it
        decode_error: str | None = None
        decode_not_final = False
        luma: np.ndarray | None
        frame_time_sec: float | None = None
        try:
            luma, pose_trajectory, frame_time_sec = _extract_representative_luma(primary, width=width, height=height)
        except FrameDecodeError as exc:
            # No frame: no pose, trajectory or coherent audit; the predictions for the moment need no pixels
            luma, pose_trajectory, decode_error = None, [], str(exc)
            decode_not_final = isinstance(exc, FrameDecodeNotFinal)
        # Every prediction is for the moment of the frame decoded: the recorded start of the clip plus the frame's
        # time in it [inference: QuickTime's creationdate marks the start of recording]. Without a frame, the start.
        # A moment outside the ephemeris' 1800 to 2050 gets no predictions and no pose (which rests on the Moon). The
        # start is checked before the frame's time is added: near the calendar's ends the sum would leave it
        ephemeris_error: str | None = None
        if captured_at_utc is not None:
            try:
                require_ephemeris_range(captured_at_utc)
            except ValueError as exc:
                ephemeris_error = str(exc)
        frame_moment = (
            _moment_plus(captured_at_utc, frame_time_sec)
            if captured_at_utc is not None and frame_time_sec is not None and ephemeris_error is None
            else captured_at_utc
        )
        # The sky solution, ephemerides and sky brightness all need the real capture time and place;
        # a file without them gets none rather than a borrowed moment
        solution: ObservationSolution | None = None
        ephemerides: list[dict[str, Any]] = []
        sky_brightness: dict[str, Any] = {}
        coherent_audit: list[dict[str, Any]] = []
        if frame_moment is not None and ephemeris_error is None:
            try:
                require_ephemeris_range(frame_moment)
            except ValueError as exc:
                ephemeris_error = str(exc)
        if lat_deg is not None and lon_deg is not None and frame_moment is not None and ephemeris_error is None:
            if luma is not None and frame_time_sec is not None:
                solution = solve_horizon_and_beacon_pose(
                    image=luma,
                    obs_utc_iso=frame_moment,
                    observer_lat=lat_deg,
                    observer_lon=lon_deg,
                    source_asset_id=asset_id,
                    source_sha256=sha256,
                    frame_time_sec=frame_time_sec,
                    solution_id=solution_id,
                    # A clip's frame is named by its time into the clip in the pose's sentences; the luma is
                    # decoded to [0, 1] (_extract_representative_luma), so white is 1.0
                    media_kind=media_type,
                    full_scale=1.0,
                )
            ephem_objs = compute_solar_system_ephemerides(
                obs_utc_iso=frame_moment,
                lat_deg=lat_deg,
                lon_deg=lon_deg,
                **({"observation_solution_id": solution_id} if solution is not None else {}),
            )
            ephemerides = [b.to_contract_dict(source_sha256=sha256) for b in ephem_objs]
            # The ephemerides include the Moon; the sky brightness is predicted at the zenith, a stated target
            moon_alt = float(next(b for b in ephem_objs if b.name == "Moon").alt_deg)
            sky_brightness = predict_sky_brightness(
                frame_moment, moon_alt_deg=moon_alt, target_alt_deg=90.0, sep_from_moon_deg=90.0 - moon_alt,
                target="zenith",
            )
            coherent_audit = (
                integrate_wcs_coherent_star_trajectories(
                    frames=[luma],
                    wcs=solution.wcs,
                    pose_trajectory=pose_trajectory,
                    # The frame is a native-size decode of the recording, but the horizon pose is never held-out verified
                    wcs_verified=solution.has_verified_wcs,
                    original_pixels=True,
                    max_stars=6,
                )
                if solution is not None and solution.wcs is not None
                else []
            )

        # Relative to the uploads folder, so no answer carries an absolute path
        rel_path = primary.relative_to(up_root).as_posix()

        item = DiscoveredMediaItem(
            id=asset_id,
            filename=primary.name,
            relative_path=rel_path,
            absolute_path=str(primary.resolve()),
            sha256=sha256,
            media_type=media_type,
            mime_type=mime_type,
            width=width,
            height=height,
            duration_sec=duration_sec,
            fps=round(fps, 3) if fps is not None else None,
            video_codec=video_codec,
            has_audio=audio_stream is not None,
            audio_codec=audio_stream.get("codec_name") if audio_stream else None,
            camera_model=camera_model,
            location_iso6709=raw_iso6709,
            observer_lat=lat_deg,
            observer_lon=lon_deg,
            observer_elevation_m=elev_m,
            captured_at_utc=captured_at_utc,
            aliases=aliases,
            variants=variants,
            artifact_report_path=artifact_report_path,
            observation_solution=solution,
            ephemerides=ephemerides,
            pose_trajectory=pose_trajectory,
            predicted_sky_brightness=sky_brightness,
            coherent_star_audit=coherent_audit,
            decode_error=decode_error,
            ephemeris_error=ephemeris_error,
        )
        if not decode_not_final:
            _DISCOVERY_CACHE[cache_key] = {"item": item}
        discovered_items.append(item)

    discovered_items.sort(key=lambda item: (item.captured_at_utc or "", item.filename))
    return discovered_items, skipped
