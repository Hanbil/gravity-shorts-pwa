#!/usr/bin/env python3
"""Discover verified CC-BY 3.0 Japanese YouTube videos and select 50 clean 30-48s clip segments."""

import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
import clip_youtube as cy

ROOT = Path("/home/biladynabhan6/.gemini/antigravity/scratch/gravity-shorts-pwa")
EXISTING_CLIPS_PATH = ROOT / "data" / "clips.json"
OUT_PATH = ROOT / "data" / "raw_50_candidates.json"

SEARCH_QUERIES = [
    "peko peko vlog Japanese Podcast",
    "peko peko vlog 日本語",
    "SAKURA TIPS Japanese Listening",
    "Slow Japanese JLPT N3 Advanced Japanese Academy",
    "日本語 リスニング ポッドキャスト",
    "日本語 日常 vlog 字幕",
    "日本語 会話 勉強",
    "easy japanese podcast listening",
    "日本語 雑談 聞き流し",
    "日本 旅行 vlog 日本語",
]


def search_cc_videos(query: str) -> list[dict[str, str]]:
    """Search YouTube with Creative Commons filter (sp=EgIwAQ%253D%253D)."""
    url = "https://www.youtube.com/results?search_query=" + urllib.parse.quote(query) + "&sp=EgIwAQ%253D%253D"
    html = cy.http_get(url, headers={"User-Agent": cy.DESKTOP_UA, "Accept-Language": "ja,en;q=0.8"})
    m = re.search(r"var ytInitialData = (\{.+?\});</script>", html, re.DOTALL)
    if not m:
        return []
    data = json.loads(m.group(1))
    items: list[dict[str, str]] = []

    def walk(obj: Any) -> None:
        if isinstance(obj, dict):
            if "videoRenderer" in obj:
                vr = obj["videoRenderer"]
                vid = vr.get("videoId")
                title = "".join(r.get("text", "") for r in vr.get("title", {}).get("runs", []))
                length = vr.get("lengthText", {}).get("simpleText", "")
                owner = "".join(r.get("text", "") for r in vr.get("ownerText", {}).get("runs", []))
                if vid and length:
                    items.append({"video_id": vid, "title": title, "length": length, "owner": owner})
            for v in obj.values():
                walk(v)
        elif isinstance(obj, list):
            for x in obj:
                walk(x)

    walk(data)
    return items


def is_japanese_heavy(text: str) -> bool:
    """Return True if text is predominantly Japanese kana/kanji (not Korean/English/Chinese-only)."""
    kana = len(re.findall(r"[\u3040-\u30ff]", text))
    hangul = len(re.findall(r"[\uac00-\ud7af]", text))
    if hangul > 2:
        return False
    return kana >= 4


def verify_cc_and_avatar(video_id: str) -> tuple[bool, str | None]:
    """Check watch page for explicit Creative Commons Attribution license and channel avatar URL."""
    html = cy.http_get(
        f"https://www.youtube.com/watch?v={video_id}&hl=en",
        headers={"User-Agent": cy.DESKTOP_UA, "Accept-Language": "en-US,en;q=0.9"},
    )
    is_cc = ("Creative Commons Attribution license" in html) or ("reuse allowed" in html)
    m = re.search(r'"owner":\{"videoOwnerRenderer":\{"thumbnail":\{"thumbnails":\[\{"url":"([^"]+)"', html)
    avatar = m.group(1).replace("=s48-", "=s176-") if m else None
    return is_cc, avatar


def slice_non_overlapping_cues(
    raw_events: list[dict[str, Any]],
    video_duration: float,
    existing_ranges: list[tuple[float, float]],
    max_clips: int = 3,
    min_sec: float = 31.0,
    max_sec: float = 47.0,
) -> list[dict[str, Any]]:
    """Slice raw Japanese caption cues directly into 31-47s windows without losing verbatim short cues."""
    # Fix overlapping end times on raw cues
    cues: list[dict[str, Any]] = []
    for i, ev in enumerate(raw_events):
        txt = ev["text"].strip()
        if not txt or not is_japanese_heavy(txt):
            continue
        start = float(ev["start"])
        end = float(ev["end"])
        if i + 1 < len(raw_events) and end > float(raw_events[i + 1]["start"]):
            end = float(raw_events[i + 1]["start"])
        if end - start < 0.25:
            end = start + 0.5
        cues.append({"start": round(start, 2), "end": round(end, 2), "text": txt})

    if len(cues) < 4:
        return []

    def overlaps_existing(a: float, b: float) -> bool:
        for ea, eb in existing_ranges:
            if not (b <= ea - 5.0 or a >= eb + 5.0):
                return True
        return False

    clips: list[dict[str, Any]] = []
    # Distribute candidate start offsets across the video so clips feel varied
    start_cursor = 18.0 if video_duration >= 120 else 8.0
    idx = 0
    while idx < len(cues) and len(clips) < max_clips:
        while idx < len(cues) and cues[idx]["start"] < start_cursor:
            idx += 1
        if idx >= len(cues):
            break

        c_start = cues[idx]["start"]
        chosen: list[dict[str, Any]] = []
        j = idx
        while j < len(cues):
            dur = cues[j]["end"] - c_start
            if dur > max_sec:
                break
            # Avoid including huge >7s silent/music gaps inside a clip
            if chosen and (cues[j]["start"] - chosen[-1]["end"]) > 6.5:
                break
            chosen.append(cues[j])
            if dur >= 35.0 and re.search(r"[。？！?!]$", cues[j]["text"]):
                break
            j += 1

        if chosen:
            c_end = chosen[-1]["end"]
            dur = round(c_end - c_start, 2)
            total_ja_chars = sum(len(c["text"]) for c in chosen)
            if min_sec <= dur <= max_sec and len(chosen) >= 4 and total_ja_chars >= 70 and not overlaps_existing(c_start, c_end):
                clips.append({
                    "source_start_sec": round(c_start, 2),
                    "source_end_sec": round(c_end, 2),
                    "duration_sec": dur,
                    "cues": [
                        {
                            "start": round(c["start"] - c_start, 2),
                            "end": round(c["end"] - c_start, 2),
                            "text_ja": c["text"],
                        }
                        for c in chosen
                    ],
                })
                existing_ranges.append((c_start, c_end))
                # Jump ahead >= 60s so clips from same video cover different topics
                start_cursor = c_end + (60.0 if video_duration > 300 else 15.0)
                idx = j + 1
                continue
        idx += 1

    return clips


def main() -> int:
    existing = json.loads(EXISTING_CLIPS_PATH.read_text(encoding="utf-8"))["clips"]
    used_ranges: dict[str, list[tuple[float, float]]] = {}
    for c in existing:
        vid = c["youtube_video_id"]
        used_ranges.setdefault(vid, []).append((float(c.get("source_start_sec", 0)), float(c.get("source_end_sec", 60))))

    # Gather candidate video IDs from CC-BY searches
    candidates: list[dict[str, str]] = []
    seen_vids: set[str] = set()
    for q in SEARCH_QUERIES:
        print(f"[search] {q}", file=sys.stderr)
        try:
            for item in search_cc_videos(q):
                vid = item["video_id"]
                if vid in seen_vids:
                    continue
                # Skip Korean / non-Japanese channels by title heuristics
                if re.search(r"韓国語|한국|English|英語リスニング|TOEIC|中国語", item["title"] + " " + item["owner"]):
                    continue
                seen_vids.add(vid)
                candidates.append(item)
        except Exception as exc:
            print(f"  [warn] search failed: {exc}", file=sys.stderr)

    print(f"[info] Discovered {len(candidates)} candidate CC-BY Japanese videos", file=sys.stderr)

    collected_clips: list[dict[str, Any]] = []
    target_total = 52  # collect slight buffer (52) to pick cleanest 50

    for item in candidates:
        if len(collected_clips) >= target_total:
            break
        vid = item["video_id"]
        try:
            is_cc, avatar = verify_cc_and_avatar(vid)
            if not is_cc:
                continue
            pr = cy.fetch_player_response(vid)
            playability = pr.get("playabilityStatus", {})
            if playability.get("status") != "OK":
                continue
            details = pr.get("videoDetails", {})
            dur = float(details.get("lengthSeconds") or 0)
            if dur < 45:
                continue

            track, kind = cy.pick_japanese_caption_track(pr)
            if not track:
                continue
            events = cy.fetch_caption_events(track["baseUrl"])
            if not events:
                continue

            # Prefer up to 3 clips from manual-caption long videos, 2 from ASR videos
            max_from_vid = 3 if (kind == "manual" and dur >= 300) else 2
            ranges = used_ranges.setdefault(vid, [])
            slices = slice_non_overlapping_cues(events, dur, ranges, max_clips=max_from_vid)
            if not slices:
                continue

            author = details.get("author") or item["owner"]
            title = details.get("title") or item["title"]
            for sl in slices:
                if len(collected_clips) >= target_total:
                    break
                collected_clips.append({
                    "youtube_video_id": vid,
                    "youtube_url": f"https://www.youtube.com/watch?v={vid}",
                    "channel_name": author,
                    "channel_avatar_url": avatar,
                    "source_title": title,
                    "caption_kind": kind,
                    "license": "CC BY 3.0",
                    "license_url": "https://creativecommons.org/licenses/by/3.0/",
                    **sl,
                })
            print(f"  [ok] {vid} ({kind}, {author[:18]}): +{len(slices)} -> total {len(collected_clips)}", file=sys.stderr)
        except Exception as exc:
            print(f"  [skip] {vid}: {exc}", file=sys.stderr)

    OUT_PATH.write_text(json.dumps(collected_clips, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved {len(collected_clips)} verified CC-BY clip candidates to {OUT_PATH}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
