# /// script
# requires-python = ">=3.11"
# dependencies = ["imageio-ffmpeg==0.6.0"]
# ///
"""Prepare ISL dictionary clips for the app.

uv run scripts/prepare_clips.py download   # originals -> raw_clips/
uv run scripts/prepare_clips.py sheet      # contact sheets -> raw_clips/sheets/, to look at the originals
uv run scripts/prepare_clips.py detect     # fill missing start/end in trims.json from motion
uv run scripts/prepare_clips.py build      # trims.json -> public/isl/<TOKEN>.mp4 + isl-manifest.json
uv run scripts/prepare_clips.py review     # contact sheets of the built clips -> raw_clips/review/
uv run scripts/prepare_clips.py check      # verify public/isl against the rules (T7.3, T7.4)
"""

import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

import imageio_ffmpeg

ROOT = Path(__file__).resolve().parent.parent
TRIMS = ROOT / "scripts" / "trims.json"
RAW = ROOT / "raw_clips"
OUT = ROOT / "public" / "isl"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

SIZE = 480
FPS = 25
MOTION = 48  # side of the grayscale square used for motion detection
MAX_BYTES = 1_000_000
MAX_SECONDS = 3.0


def load_trims() -> dict:
    return json.loads(TRIMS.read_text(encoding="utf-8"))


def raw_path(token: str, clip: dict) -> Path:
    if "local" in clip:
        return (ROOT / clip["local"]).resolve()
    return RAW / f"{token}{Path(clip['file']).suffix}"


def ffmpeg(*args: str) -> str:
    result = subprocess.run([FFMPEG, "-hide_banner", *args], capture_output=True, text=True)
    return result.stderr


def probe(path: Path) -> dict:
    """Duration, size, video codec and whether there is audio, from ffmpeg's banner."""
    info = ffmpeg("-i", str(path))
    duration = re.search(r"Duration: (\d+):(\d+):([\d.]+)", info)
    video = re.search(r"Video: (\w+).*?, (\d{2,5})x(\d{2,5})", info)
    return {
        "seconds": int(duration[1]) * 3600 + int(duration[2]) * 60 + float(duration[3]),
        "codec": video[1],
        "width": int(video[2]),
        "height": int(video[3]),
        "audio": "Audio:" in info,
    }


def download() -> None:
    RAW.mkdir(exist_ok=True)
    for token, clip in load_trims()["clips"].items():
        path = raw_path(token, clip)
        if "local" in clip or path.exists():
            continue
        url = f"https://drive.google.com/uc?export=download&id={clip['drive']}"
        with urllib.request.urlopen(url) as response:
            data = response.read()
        if not data[4:8] == b"ftyp":
            sys.exit(f"{token}: download is not an MP4 (Drive may need a confirmation page)")
        path.write_bytes(data)
        print(f"{token}: {len(data) / 1e6:.1f} MB")


def contact_sheet(path: Path, target: Path, per_second: int) -> dict:
    """Frames at per_second, 6 per row, each stamped with its time."""
    info = probe(path)
    rows = max(1, int(info["seconds"] * per_second / 6) + 1)
    ffmpeg(
        "-y", "-i", str(path),
        "-vf", (
            f"fps={per_second},scale=240:-2,"
            "drawtext=text='%{pts\\:hms}':x=4:y=4:fontsize=18:fontcolor=yellow:box=1:boxcolor=black,"
            f"tile=6x{rows}"
        ),
        "-frames:v", "1", str(target),
    )
    return info


def sheet() -> None:
    out = RAW / "sheets"
    out.mkdir(parents=True, exist_ok=True)
    for token, clip in load_trims()["clips"].items():
        info = contact_sheet(raw_path(token, clip), out / f"{token}.jpg", 2)
        print(f"{token}: {info['seconds']:.1f} s, {info['width']}x{info['height']}, audio={info['audio']}")


def review() -> None:
    out = RAW / "review"
    out.mkdir(parents=True, exist_ok=True)
    for path in sorted(OUT.glob("*.mp4")):
        contact_sheet(path, out / f"{path.stem}.jpg", 4)
    print(f"Sheets in {out}")


def first_departure(frames: list[bytes], rest: bytes) -> int:
    """Index of the first frame that differs from the rest pose for 3 frames in a row."""
    diffs = [sum(abs(a - b) for a, b in zip(f, rest)) / len(rest) for f in frames]
    threshold = max(diffs) * 0.2
    for i in range(len(diffs) - 2):
        if all(d > threshold for d in diffs[i:i + 3]):
            return i
    return 0


def motion_window(path: Path) -> tuple[float, float]:
    """Start and end (s) of the sign between the opening and closing rest poses."""
    frame_size = MOTION * MOTION
    raw = subprocess.run(
        [FFMPEG, "-v", "error", "-i", str(path),
         "-vf", f"crop='min(iw,ih)':'min(iw,ih)',scale={MOTION}:{MOTION},fps={FPS},format=gray",
         "-f", "rawvideo", "-"],
        capture_output=True,
    ).stdout
    frames = [raw[i:i + frame_size] for i in range(0, len(raw) - frame_size + 1, frame_size)]
    # Rest poses are taken a few frames in from each end, past any encoding blip.
    # A held handshape still differs from rest, so holds stay inside the sign.
    start_frame = first_departure(frames, frames[3])
    end_frame = len(frames) - 1 - first_departure(frames[::-1], frames[-4])

    start = max(0.0, start_frame / FPS - 0.08)
    end = min(len(frames) / FPS, (end_frame + 1) / FPS + 0.08)
    # Over the limit, the tail is the hands going back down to rest: cut it.
    end = min(end, start + MAX_SECONDS)
    return round(start, 2), round(end, 2)


def square_crop(position: float) -> str:
    """Square crop; position 0 = left edge, 0.5 = centre, 1 = right edge."""
    return f"crop='min(iw,ih)':'min(iw,ih)':'(iw-min(iw,ih))*{position}':'(ih-min(iw,ih))/2'"


def strip_pixels(path: Path, side: int, position: float, last: bool) -> list[tuple[int, int, int]]:
    """RGB pixels of the top-left strip of the square crop, first or last frame."""
    w, h = side // 4, int(side * 0.4)
    raw = subprocess.run(
        [FFMPEG, "-v", "error", *(["-sseof", "-0.2"] if last else []), "-i", str(path),
         "-vf", f"{square_crop(position)},crop={w}:{h}:0:0", "-frames:v", "1",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        capture_output=True,
    ).stdout
    return [tuple(raw[i:i + 3]) for i in range(0, w * h * 3, 3)]


def caption_cover(path: Path, position: float) -> str:
    """drawbox filter hiding the English caption where it reaches into the crop.

    The caption is the only thing in the top-left strip that differs from the
    background in both the first and the last frame (the hands are at rest).
    """
    side = min(probe(path)["width"], probe(path)["height"])
    w = side // 4
    first, last = strip_pixels(path, side, position, False), strip_pixels(path, side, position, True)
    grey = lambda p: sum(p) / 3
    bg = tuple(sorted(c[k] for c in first)[len(first) // 2] for k in range(3))
    hits = [
        (i % w, i // w) for i, (a, b) in enumerate(zip(first, last))
        if abs(grey(a) - grey(bg)) > 12 and abs(grey(b) - grey(bg)) > 12
    ]
    if len(hits) < 30:
        return ""
    x1 = max(x for x, _ in hits) + 10
    y0, y1 = max(0, min(y for _, y in hits) - 10), max(y for _, y in hits) + 10
    color = "0x{:02x}{:02x}{:02x}".format(*bg)
    return f",drawbox=x=0:y={y0}:w={x1}:h={y1 - y0}:color={color}:t=fill"


def detect() -> None:
    trims = load_trims()
    for token, clip in trims["clips"].items():
        if "review" in clip or clip["start"] is not None:
            continue
        clip["start"], clip["end"] = motion_window(raw_path(token, clip))
        length = clip["end"] - clip["start"]
        print(f"{token}: {clip['start']}-{clip['end']} ({length:.2f} s){'  TOO LONG' if length > MAX_SECONDS else ''}")
    items = list(trims["clips"].items())
    lines = ["{", f'  "source": {json.dumps(trims["source"])},', f'  "note": {json.dumps(trims["note"])},', '  "clips": {']
    for i, (token, clip) in enumerate(items):
        lines.append(f"    {json.dumps(token) + ':':<14}{json.dumps(clip, ensure_ascii=False)}" + ("," if i < len(items) - 1 else ""))
    lines += ["  }", "}"]
    TRIMS.write_text("\n".join(lines) + "\n", encoding="utf-8")


def build() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    trims = load_trims()
    manifest = {"source": trims["source"], "tokens": {}}
    for token, clip in trims["clips"].items():
        if clip["start"] is None or clip["end"] is None:
            print(f"{token}: skipped, no trim points ({clip.get('review', 'run detect')})")
            continue
        target = OUT / f"{token}.mp4"
        source = raw_path(token, clip)
        if "rect" in clip:
            # Screen recordings: an exact square [x, y, side] round the signer, clear of slides and logos.
            x, y, side = clip["rect"]
            crop = f"crop={side}:{side}:{x}:{y}"
        else:
            position = clip.get("crop", 0.5)
            crop = f"{square_crop(position)}{caption_cover(source, position)}"
        ffmpeg(
            "-y", "-ss", str(clip["start"]), "-to", str(clip["end"]), "-i", str(source),
            "-vf", f"{crop},scale={SIZE}:{SIZE},fps={FPS}",
            "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "26", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", str(target),
        )
        manifest["tokens"][token] = {"file": f"{token}.mp4", "seconds": round(probe(target)["seconds"], 2)}
        for key in ("unverified", "credit"):
            if key in clip:
                manifest["tokens"][token][key] = clip[key]
        print(f"{token}: {target.stat().st_size / 1000:.0f} kB")
    (OUT / "isl-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    check()


def check() -> None:
    manifest = json.loads((OUT / "isl-manifest.json").read_text(encoding="utf-8"))
    listed = {entry["file"] for entry in manifest["tokens"].values()}
    present = {p.name for p in OUT.glob("*.mp4")}
    problems = [f"missing file {f}" for f in sorted(listed - present)]
    problems += [f"file not in manifest {f}" for f in sorted(present - listed)]
    for name in sorted(listed & present):
        path = OUT / name
        info = probe(path)
        if (info["width"], info["height"]) != (SIZE, SIZE):
            problems.append(f"{name}: {info['width']}x{info['height']}")
        if info["codec"] != "h264":
            problems.append(f"{name}: codec {info['codec']}")
        if info["audio"]:
            problems.append(f"{name}: has audio")
        if path.stat().st_size >= MAX_BYTES:
            problems.append(f"{name}: {path.stat().st_size} bytes")
        if info["seconds"] > MAX_SECONDS + 0.05:
            problems.append(f"{name}: {info['seconds']:.2f} s")
    print("\n".join(problems) if problems else f"OK: {len(listed)} clips")
    if problems:
        sys.exit(1)


if __name__ == "__main__":
    {"download": download, "sheet": sheet, "detect": detect, "build": build, "review": review, "check": check}[sys.argv[1]]()
