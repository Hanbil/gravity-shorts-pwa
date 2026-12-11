#!/usr/bin/env python3
"""Slice 50 verified CC-BY clips into compact mobile-ready MP4s with frame-accurate PTS trim + 50ms acoustic snapping."""

import concurrent.futures
import json
import math
import re
import struct
import subprocess
import sys
import urllib.request
from pathlib import Path
from typing import Any

YTDLP = "/home/biladynabhan6/.gemini/antigravity/scratch/tools/yt-dlp"
FFMPEG = "/tmp/ffmpeg"
ROOT = Path("/home/biladynabhan6/.gemini/antigravity/scratch/gravity-shorts-pwa")
IN_PATH = ROOT / "data" / "raw_50_candidates.json"
OUT_META = ROOT / "data" / "sliced_50_meta.json"
OUT_DIR = ROOT / "videos"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36"


def http_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def get_video_hls_urls(vid: str) -> tuple[str, str]:
    """Fetch HLS video (<=480p H.264) and audio (AAC) m3u8 URLs once per YouTube video."""
    v_res = subprocess.run(
        [YTDLP, "--no-playlist", "-f", "230/231/93/bestvideo[height<=480][protocol=m3u8_native]", "-g", f"https://www.youtube.com/watch?v={vid}"],
        check=True, capture_output=True, text=True,
    )
    a_res = subprocess.run(
        [YTDLP, "--no-playlist", "-f", "234/233/bestaudio[protocol=m3u8_native]", "-g", f"https://www.youtube.com/watch?v={vid}"],
        check=True, capture_output=True, text=True,
    )
    v_url = [l.strip() for l in v_res.stdout.splitlines() if l.strip().startswith("http")][0]
    a_url = [l.strip() for l in a_res.stdout.splitlines() if l.strip().startswith("http")][0]
    return v_url, a_url


def parse_m3u8(m3u8_url: str) -> tuple[str | None, list[tuple[float, float, str]]]:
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
    return init_uri, segments


def download_window(init_uri: str | None, segments: list[tuple[float, float, str]], start_sec: float, end_sec: float, out_path: Path) -> float:
    chosen = [s for s in segments if s[1] >= max(0.0, start_sec - 0.5) and s[0] <= end_sec + 1.0]
    if not chosen:
        raise RuntimeError(f"No HLS segments overlapped {start_sec}..{end_sec}")
    win_start = chosen[0][0]
    with out_path.open("wb") as fh:
        if init_uri:
            fh.write(http_bytes(init_uri))
        for _, _, seg_url in chosen:
            fh.write(http_bytes(seg_url))
    return win_start


def detect_speech_islands(mp4_path: Path) -> list[tuple[float, float]]:
    """Return 50ms high-pass RMS speech islands (start_s, end_s) for exact karaoke alignment."""
    raw = subprocess.run(
        [FFMPEG, "-v", "error", "-i", str(mp4_path), "-ac", "1", "-ar", "8000", "-f", "s16le", "-"],
        check=True, capture_output=True,
    ).stdout
    samples = struct.unpack(f"<{len(raw) // 2}h", raw)
    if len(samples) < 800:
        return []
    hp = [samples[i] - 0.85 * samples[i - 1] for i in range(1, len(samples))]
    step = 400  # 50ms
    rms = [math.sqrt(sum(x * x for x in hp[i : i + step]) / step) for i in range(0, len(hp) - step + 1, step)]
    s_rms = sorted(rms)
    floor = s_rms[int(len(s_rms) * 0.20)]
    peak = s_rms[int(len(s_rms) * 0.92)]
    thr = max(floor * 1.85, peak * 0.15, 170.0)
    active = [v >= thr for v in rms]
    for i in range(1, len(active) - 1):
        if not active[i] and active[i - 1] and active[i + 1]:
            active[i] = True
    for i in range(1, len(active) - 2):
        if not active[i] and not active[i + 1] and active[i - 1] and active[i + 2]:
            active[i] = active[i + 1] = True

    islands: list[tuple[float, float]] = []
    st = None
    for i, on in enumerate(active):
        t = i * 0.05
        if on and st is None:
            st = t
        elif not on and st is not None:
            if t - st >= 0.12:
                islands.append((round(st, 2), round(t, 2)))
            st = None
    if st is not None:
        islands.append((round(st, 2), round(len(active) * 0.05, 2)))
    return islands


def snap_cues_to_audio(cues: list[dict[str, Any]], islands: list[tuple[float, float]], dur: float) -> list[dict[str, Any]]:
    """Trim dead silence off each cue's start/end using detected 50ms acoustic islands."""
    if not islands:
        return cues
    snapped: list[dict[str, Any]] = []
    for idx, cue in enumerate(cues):
        cs = max(0.0, float(cue["start"]))
        ce = min(dur, float(cue["end"]))
        overlapping = [isl for isl in islands if isl[1] > cs - 0.15 and isl[0] < ce + 0.15]
        if overlapping:
            new_s = max(cs - 0.12, min(ce - 0.25, overlapping[0][0]))
            new_e = min(ce + 0.12, max(new_s + 0.25, overlapping[-1][1]))
            # Keep monotonic with previous cue
            if snapped and new_s < snapped[-1]["end"]:
                new_s = snapped[-1]["end"]
            if new_e <= new_s + 0.15:
                new_e = min(dur, max(ce, new_s + 0.35))
            snapped.append({"start": round(new_s, 2), "end": round(new_e, 2), "text_ja": cue["text_ja"]})
        else:
            if snapped and cs < snapped[-1]["end"]:
                cs = snapped[-1]["end"]
            if ce <= cs + 0.15:
                ce = min(dur, cs + 0.35)
            snapped.append({"start": round(cs, 2), "end": round(ce, 2), "text_ja": cue["text_ja"]})
    return snapped


def process_video_group(vid: str, group: list[tuple[int, dict[str, Any]]]) -> list[dict[str, Any]]:
    """Fetch HLS playlists once for vid, then slice all its candidate clips accurately."""
    v_m3u8, a_m3u8 = get_video_hls_urls(vid)
    v_init, v_segs = parse_m3u8(v_m3u8)
    a_init, a_segs = parse_m3u8(a_m3u8)

    results: list[dict[str, Any]] = []
    for num, cand in group:
        cid = f"clip_cc_{num:03d}"
        final_mp4 = OUT_DIR / f"{cid}.mp4"
        start = float(cand["source_start_sec"])
        end = float(cand["source_end_sec"])
        dur = round(end - start, 3)

        if not (final_mp4.exists() and final_mp4.stat().st_size > 100_000):
            v_tmp = Path(f"/tmp/{cid}_v.ts")
            a_tmp = Path(f"/tmp/{cid}_a.ts")
            v_tmp.unlink(missing_ok=True)
            a_tmp.unlink(missing_ok=True)
            try:
                v_win = download_window(v_init, v_segs, start, end, v_tmp)
                a_win = download_window(a_init, a_segs, start, end, a_tmp)
                v_off = max(0.0, round(start - v_win, 3))
                a_off = max(0.0, round(start - a_win, 3))

                # Frame-accurate filtergraph trim with PTS reset: eliminates keyframe drift!
                fg = (
                    f"[0:v]setpts=PTS-STARTPTS,trim=start={v_off}:duration={dur},setpts=PTS-STARTPTS,scale=480:-2[v];"
                    f"[1:a]asetpts=PTS-STARTPTS,atrim=start={a_off}:duration={dur},asetpts=PTS-STARTPTS[a]"
                )
                cmd = [
                    FFMPEG, "-y", "-v", "error",
                    "-i", str(v_tmp),
                    "-i", str(a_tmp),
                    "-filter_complex", fg,
                    "-map", "[v]", "-map", "[a]",
                    "-c:v", "libx264", "-profile:v", "main", "-pix_fmt", "yuv420p",
                    "-crf", "29", "-preset", "superfast",
                    "-c:a", "aac", "-b:a", "56k", "-ac", "1",
                    "-movflags", "+faststart",
                    str(final_mp4),
                ]
                proc = subprocess.run(cmd, capture_output=True, text=True)
                if proc.returncode != 0:
                    raise RuntimeError(f"ffmpeg failed for {cid}: {proc.stderr[-300:]}")
            finally:
                v_tmp.unlink(missing_ok=True)
                a_tmp.unlink(missing_ok=True)

        islands = detect_speech_islands(final_mp4)
        snapped_cues = snap_cues_to_audio(cand["cues"], islands, dur)
        size_mb = final_mp4.stat().st_size / 1048576
        print(f"  [ok] {cid}.mp4 ({size_mb:.2f} MB, {dur:.1f}s, {len(snapped_cues)} cues, {len(islands)} islands)", flush=True)

        results.append({
            "clip_id": cid,
            "youtube_video_id": vid,
            "youtube_url": cand["youtube_url"],
            "video_url": f"./videos/{cid}.mp4",
            "license": "CC BY 3.0",
            "license_url": "https://creativecommons.org/licenses/by/3.0/",
            "channel_name": cand["channel_name"],
            "channel_avatar_url": cand["channel_avatar_url"],
            "source_title": cand["source_title"],
            "caption_kind": cand["caption_kind"],
            "source_start_sec": start,
            "source_end_sec": end,
            "start_sec": 0.0,
            "end_sec": round(dur, 2),
            "duration_sec": round(dur, 2),
            "cues": snapped_cues,
        })
    return results


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    candidates = json.loads(IN_PATH.read_text(encoding="utf-8"))[:50]

    # Group by YouTube video ID so each video's m3u8 is fetched only once
    by_vid: dict[str, list[tuple[int, dict[str, Any]]]] = {}
    for i, cand in enumerate(candidates, start=7):
        by_vid.setdefault(cand["youtube_video_id"], []).append((i, cand))

    print(f"[batch] Slicing {len(candidates)} clips across {len(by_vid)} CC-BY videos (2 workers)...", flush=True)
    all_sliced: list[dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futs = {pool.submit(process_video_group, vid, grp): vid for vid, grp in by_vid.items()}
        for fut in concurrent.futures.as_completed(futs):
            vid = futs[fut]
            try:
                all_sliced.extend(fut.result())
            except Exception as exc:
                print(f"  [warn] Video {vid} failed: {exc}", file=sys.stderr, flush=True)

    all_sliced.sort(key=lambda x: x["clip_id"])
    OUT_META.write_text(json.dumps(all_sliced, ensure_ascii=False, indent=2), encoding="utf-8")
    total_mb = sum((OUT_DIR / f"{x['clip_id']}.mp4").stat().st_size for x in all_sliced) / 1048576
    print(f"DONE: Sliced {len(all_sliced)} clips ({total_mb:.1f} MB total) -> {OUT_META}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
