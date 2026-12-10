#!/usr/bin/env python3
"""Slice verified CC-BY YouTube clips into compact mobile-ready MP4s (0% ads) via HLS + local ffmpeg."""

import json
import re
import subprocess
import urllib.request
from pathlib import Path

YTDLP = "/home/biladynabhan6/.gemini/antigravity/scratch/tools/yt-dlp"
FFMPEG = "/tmp/ffmpeg"
ROOT = Path("/home/biladynabhan6/.gemini/antigravity/scratch/gravity-shorts-pwa")
CLIPS_JSON = ROOT / "data" / "clips.json"
OUT_DIR = ROOT / "videos"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36"


def http_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def get_stream_url(vid: str, fmt_selector: str) -> str:
    res = subprocess.run(
        [YTDLP, "--no-playlist", "-f", fmt_selector, "-g", f"https://www.youtube.com/watch?v={vid}"],
        check=True,
        capture_output=True,
        text=True,
    )
    lines = [l.strip() for l in res.stdout.splitlines() if l.strip().startswith("http")]
    if not lines:
        raise RuntimeError(f"No URL for {vid} format {fmt_selector}")
    return lines[0]


def download_hls_window(m3u8_url: str, start_sec: float, end_sec: float, out_path: Path) -> float:
    """Download only HLS segments overlapping [start_sec, end_sec]; return actual window start timestamp."""
    playlist = http_bytes(m3u8_url).decode("utf-8", errors="replace")
    lines = [l.strip() for l in playlist.splitlines() if l.strip()]

    init_uri = None
    segments: list[tuple[float, float, str]] = []
    cur_t = 0.0
    pending_dur = None

    for line in lines:
        if line.startswith("#EXT-X-MAP:"):
            m = re.search(r'URI="([^"]+)"', line)
            if m:
                init_uri = m.group(1)
        elif line.startswith("#EXTINF:"):
            m = re.match(r"#EXTINF:([0-9.]+)", line)
            if m:
                pending_dur = float(m.group(1))
        elif not line.startswith("#") and pending_dur is not None:
            seg_start = cur_t
            seg_end = cur_t + pending_dur
            segments.append((seg_start, seg_end, line))
            cur_t = seg_end
            pending_dur = None

    chosen = [s for s in segments if s[1] >= max(0.0, start_sec - 1.0) and s[0] <= end_sec + 1.5]
    if not chosen:
        raise RuntimeError(f"No HLS segments overlapped {start_sec}..{end_sec}")

    window_start = chosen[0][0]
    with out_path.open("wb") as fh:
        if init_uri:
            fh.write(http_bytes(init_uri))
        for _, _, seg_url in chosen:
            fh.write(http_bytes(seg_url))
    return window_start


def slice_one(clip: dict) -> Path:
    cid = clip["clip_id"]
    vid = clip["youtube_video_id"]
    start = float(clip["source_start_sec"])
    end = float(clip["source_end_sec"])
    dur = round(end - start, 3)

    if clip.get("license") != "CC BY 3.0":
        raise RuntimeError(f"Refusing to slice non-CC-BY clip: {cid}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    final_mp4 = OUT_DIR / f"{cid}.mp4"
    if final_mp4.exists() and final_mp4.stat().st_size > 100_000:
        print(f"[skip] {cid} already exists ({final_mp4.stat().st_size / 1048576:.2f} MB)", flush=True)
        return final_mp4

    print(f"[slice] {cid} ({vid} {start}s..{end}s = {dur}s)", flush=True)
    v_tmp = Path(f"/tmp/{cid}_v.ts")
    a_tmp = Path(f"/tmp/{cid}_a.ts")
    v_tmp.unlink(missing_ok=True)
    a_tmp.unlink(missing_ok=True)

    # Prefer HLS H.264 360p (230/231/93) + HLS AAC audio (234/233)
    v_m3u8 = get_stream_url(vid, "230/231/93/bestvideo[height<=480][protocol=m3u8_native]")
    a_m3u8 = get_stream_url(vid, "234/233/bestaudio[protocol=m3u8_native]")

    v_win_start = download_hls_window(v_m3u8, start, end, v_tmp)
    a_win_start = download_hls_window(a_m3u8, start, end, a_tmp)

    v_offset = max(0.0, round(start - v_win_start, 3))
    a_offset = max(0.0, round(start - a_win_start, 3))
    print(f"  [hls] v={v_tmp.stat().st_size/1048576:.2f}MB (off {v_offset}s), a={a_tmp.stat().st_size/1048576:.2f}MB (off {a_offset}s)", flush=True)

    # Local ffmpeg mux + re-encode to universal iOS/Android H.264/AAC faststart MP4
    cmd_ff = [
        FFMPEG,
        "-y",
        "-ss", str(v_offset),
        "-i", str(v_tmp),
        "-ss", str(a_offset),
        "-i", str(a_tmp),
        "-t", str(dur),
        "-map", "0:v:0",
        "-map", "1:a:0",
        "-vf", "scale=640:-2",
        "-c:v", "libx264",
        "-profile:v", "main",
        "-pix_fmt", "yuv420p",
        "-crf", "27",
        "-preset", "veryfast",
        "-c:a", "aac",
        "-b:a", "96k",
        "-ac", "2",
        "-movflags", "+faststart",
        str(final_mp4),
    ]
    proc = subprocess.run(cmd_ff, capture_output=True, text=True)
    v_tmp.unlink(missing_ok=True)
    a_tmp.unlink(missing_ok=True)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg failed ({proc.returncode}): {proc.stderr[-500:]}")

    size_mb = final_mp4.stat().st_size / (1024 * 1024)
    print(f"  [ok] {final_mp4.name} ({size_mb:.2f} MB)", flush=True)
    return final_mp4


def main() -> int:
    data = json.loads(CLIPS_JSON.read_text(encoding="utf-8"))
    clips = data.get("clips", data)
    for clip in clips:
        slice_one(clip)
    print(f"Done! Sliced {len(clips)} CC-BY clips into {OUT_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
