#!/usr/bin/env python3
"""Discover embeddable Japanese YouTube videos, fetch captions, and slice 30-60s clips."""

import argparse
import html
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

USER_AGENT = "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip"
DESKTOP_UA = (
    "Mozilla/5.0 (X11; Linux x86_64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)
DEFAULT_INNERTUBE_KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8"
INNERTUBE_URL = f"https://www.youtube.com/youtubei/v1/player?key={DEFAULT_INNERTUBE_KEY}&prettyPrint=false"
YOUTUBE_NS = {"atom": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015"}


def http_get(url: str, headers: dict[str, str] | None = None, timeout: int = 20) -> str:
    """Perform an HTTP GET and return UTF-8 decoded body."""
    req = urllib.request.Request(url, headers=headers or {"User-Agent": DESKTOP_UA, "Accept-Language": "ja,en;q=0.8"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def http_post_json(url: str, payload: dict[str, Any], headers: dict[str, str] | None = None, timeout: int = 20) -> dict[str, Any]:
    """Perform an HTTP POST with JSON payload and return parsed JSON."""
    data = json.dumps(payload).encode("utf-8")
    merged_headers = {"Content-Type": "application/json", "User-Agent": USER_AGENT}
    if headers:
        merged_headers.update(headers)
    req = urllib.request.Request(url, data=data, headers=merged_headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def extract_video_id(value: str) -> str:
    """Extract a 11-char YouTube video ID from a URL or return directly if already an ID."""
    value = value.strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", value):
        return value
    parsed = urllib.parse.urlparse(value)
    if parsed.hostname in ("youtu.be", "www.youtu.be"):
        return parsed.path.lstrip("/").split("/")[0]
    qs = urllib.parse.parse_qs(parsed.query)
    if "v" in qs:
        return qs["v"][0]
    match = re.search(r"/(?:embed|shorts|live)/([A-Za-z0-9_-]{11})", parsed.path)
    if match:
        return match.group(1)
    raise ValueError(f"Cannot extract video ID from: {value}")


def discover_channel(handle: str, max_videos: int = 8) -> dict[str, Any]:
    """Resolve channel handle to channelId, avatar URL, and recent video IDs via RSS."""
    normalized = handle if handle.startswith("@") else f"@{handle}"
    page_url = f"https://www.youtube.com/{normalized}"
    page_html = http_get(page_url, headers={"User-Agent": DESKTOP_UA, "Accept-Language": "en-US,en;q=0.9"})

    cid_match = re.search(r'"externalId"\s*:\s*"(UC[A-Za-z0-9_-]+)"', page_html)
    if not cid_match:
        cid_match = re.search(r'https://www\.youtube\.com/channel/(UC[A-Za-z0-9_-]+)', page_html)
    if not cid_match:
        raise RuntimeError(f"Could not find channelId for {handle}")
    channel_id = cid_match.group(1)

    avatar_match = re.search(r'"avatar"\s*:\s*\{"thumbnails"\s*:\s*\[\{"url"\s*:\s*"([^"]+)"', page_html)
    if not avatar_match:
        avatar_match = re.search(r'<meta property="og:image" content="([^"]+)"', page_html)
    avatar_url = avatar_match.group(1).replace("\\u0026", "&") if avatar_match else None

    rss_xml = http_get(f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}")
    root = ET.fromstring(rss_xml)
    title_el = root.find("atom:title", YOUTUBE_NS)
    channel_name = title_el.text.strip() if title_el is not None and title_el.text else normalized

    videos = []
    for entry in root.findall("atom:entry", YOUTUBE_NS):
        vid_el = entry.find("yt:videoId", YOUTUBE_NS)
        vtitle_el = entry.find("atom:title", YOUTUBE_NS)
        link_el = entry.find("atom:link", YOUTUBE_NS)
        if vid_el is None or not vid_el.text:
            continue
        href = link_el.attrib.get("href", "") if link_el is not None else ""
        # Skip YouTube Shorts URLs since we want longer videos to slice 30-60s clips from
        if "/shorts/" in href:
            continue
        videos.append({
            "video_id": vid_el.text.strip(),
            "title": vtitle_el.text.strip() if vtitle_el is not None and vtitle_el.text else "",
            "url": f"https://www.youtube.com/watch?v={vid_el.text.strip()}",
        })
        if len(videos) >= max_videos:
            break

    return {
        "handle": normalized,
        "channel_id": channel_id,
        "channel_name": channel_name,
        "channel_avatar_url": avatar_url,
        "videos": videos,
    }


def check_oembed(video_id: str) -> dict[str, Any] | None:
    """Verify embed availability via YouTube oEmbed endpoint."""
    oembed_url = f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json"
    try:
        return json.loads(http_get(oembed_url))
    except urllib.error.HTTPError:
        return None


def fetch_player_response(video_id: str) -> dict[str, Any]:
    """Fetch player response using Innertube Android API with watch-page fallback."""
    payload = {
        "context": {
            "client": {
                "clientName": "ANDROID",
                "clientVersion": "20.10.38",
                "androidSdkVersion": 34,
                "hl": "ja",
                "gl": "JP",
            }
        },
        "videoId": video_id,
    }
    try:
        data = http_post_json(INNERTUBE_URL, payload)
        if data.get("captions") or data.get("videoDetails"):
            return data
    except Exception:
        pass

    watch_html = http_get(
        f"https://www.youtube.com/watch?v={video_id}&hl=ja",
        headers={"User-Agent": DESKTOP_UA, "Accept-Language": "ja,en;q=0.8"},
    )
    match = re.search(r"ytInitialPlayerResponse\s*=\s*(\{.+?\})\s*;\s*(?:var|const|let|<\/script>)", watch_html, re.DOTALL)
    if not match:
        raise RuntimeError(f"Could not locate ytInitialPlayerResponse for {video_id}")
    return json.loads(match.group(1))


def pick_japanese_caption_track(player_data: dict[str, Any]) -> tuple[dict[str, Any] | None, str]:
    """Pick the best Japanese caption track (prefer manual over ASR)."""
    tracks = (
        player_data.get("captions", {})
        .get("playerCaptionsTracklistRenderer", {})
        .get("captionTracks", [])
    )
    ja_tracks = [t for t in tracks if t.get("languageCode", "").startswith("ja")]
    if not ja_tracks:
        return None, "none"
    manual = [t for t in ja_tracks if t.get("kind") != "asr"]
    if manual:
        return manual[0], "manual"
    return ja_tracks[0], "asr"


def clean_caption_text(raw: str) -> str:
    """Normalize caption text by stripping newlines and bracketed sound tags."""
    text = html.unescape(raw).replace("\n", " ").replace("\r", " ")
    text = re.sub(r"\s+", " ", text).strip()
    return text


def fetch_caption_events(base_url: str) -> list[dict[str, Any]]:
    """Fetch caption events in json3 format (with XML fallback)."""
    clean_url = re.sub(r"&fmt=[^&]+", "", base_url)
    sep = "&" if "?" in clean_url else "?"
    caption_headers = {"User-Agent": USER_AGENT, "Accept-Language": "ja,en;q=0.8"}
    try:
        raw_json = http_get(f"{clean_url}{sep}fmt=json3", headers=caption_headers)
        parsed = json.loads(raw_json)
        events = []
        for ev in parsed.get("events", []):
            segs = ev.get("segs")
            if not segs or "tStartMs" not in ev:
                continue
            t_start = ev["tStartMs"] / 1000.0
            dur = (ev.get("dDurationMs") or 2000) / 1000.0
            words = []
            pieces = []
            for seg in segs:
                utf8 = seg.get("utf8", "")
                if not utf8 or utf8 == "\n":
                    continue
                offset_s = (seg.get("tOffsetMs") or 0) / 1000.0
                pieces.append(utf8)
                words.append({"text": utf8, "t": round(t_start + offset_s, 3)})
            text = clean_caption_text("".join(pieces))
            if not text or re.fullmatch(r"[\[\(（【♪♫\s\.\-\]）)】]+", text):
                continue
            events.append({
                "start": round(t_start, 3),
                "end": round(t_start + dur, 3),
                "text": text,
                "raw_words": words,
            })
        if events:
            return events
    except Exception:
        pass

    xml_text = http_get(clean_url, headers=caption_headers)
    root = ET.fromstring(xml_text)
    events = []
    for node in root.findall(".//text"):
        start = float(node.attrib.get("start", "0"))
        dur = float(node.attrib.get("dur", "2"))
        text = clean_caption_text("".join(node.itertext()))
        if not text:
            continue
        events.append({
            "start": round(start, 3),
            "end": round(start + dur, 3),
            "text": text,
            "raw_words": [],
        })
    return events


def merge_into_sentences(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Merge caption events into sentence-level units based on punctuation or pauses."""
    if not events:
        return []

    # Fix overlapping end times so cues are monotonic
    cleaned: list[dict[str, Any]] = []
    for i, ev in enumerate(events):
        end = ev["end"]
        if i + 1 < len(events) and end > events[i + 1]["start"]:
            end = events[i + 1]["start"]
        if end <= ev["start"]:
            end = round(ev["start"] + 0.5, 3)
        cleaned.append({**ev, "end": round(end, 3)})

    sentences: list[dict[str, Any]] = []
    buf_text: list[str] = []
    buf_start = cleaned[0]["start"]
    buf_end = cleaned[0]["end"]

    for i, ev in enumerate(cleaned):
        if not buf_text:
            buf_start = ev["start"]
        buf_text.append(ev["text"])
        buf_end = ev["end"]

        joined = clean_caption_text("".join(buf_text))
        next_gap = (cleaned[i + 1]["start"] - buf_end) if i + 1 < len(cleaned) else 999.0
        ends_sentence = bool(re.search(r"[。？！?!.]$", joined))
        long_enough = len(joined) >= 28 and next_gap >= 0.45
        too_long = len(joined) >= 55

        if ends_sentence or long_enough or too_long or i == len(cleaned) - 1:
            sentences.append({
                "start": round(buf_start, 2),
                "end": round(buf_end, 2),
                "text_ja": joined,
            })
            buf_text = []

    return sentences


def slice_clips(sentences: list[dict[str, Any]], video_duration: float, min_sec: float = 30.0, max_sec: float = 60.0) -> list[dict[str, Any]]:
    """Slice sentences into natural 30-60 second clips at sentence boundaries."""
    if not sentences:
        return []

    clips: list[dict[str, Any]] = []
    # Skip first ~12s intro when video is >= 90s to land directly on main content
    start_idx = 0
    if video_duration >= 90:
        for idx, s in enumerate(sentences):
            if s["start"] >= 12.0:
                start_idx = idx
                break

    i = start_idx
    while i < len(sentences):
        clip_start = sentences[i]["start"]
        chosen: list[dict[str, Any]] = []
        j = i
        while j < len(sentences):
            candidate_end = sentences[j]["end"]
            dur = candidate_end - clip_start
            if dur > max_sec:
                break
            chosen.append(sentences[j])
            if dur >= 42.0:
                break
            j += 1

        if chosen:
            clip_end = chosen[-1]["end"]
            dur = round(clip_end - clip_start, 2)
            if min_sec <= dur <= max_sec and len(chosen) >= 3:
                clips.append({
                    "start_sec": round(clip_start, 2),
                    "end_sec": round(clip_end, 2),
                    "duration_sec": dur,
                    "sentences": chosen,
                })
                # Jump forward past this clip so candidates don't overlap
                i = j + 1
                if len(clips) >= 3:
                    break
                continue
        i += 1

    return clips


def process_video(video_id: str, channel_meta: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """Validate embeddability, fetch Japanese captions, and return 30-60s candidate clips."""
    oembed = check_oembed(video_id)
    if not oembed:
        print(f"  [skip] {video_id}: oEmbed unavailable", file=sys.stderr)
        return None

    player = fetch_player_response(video_id)
    playability = player.get("playabilityStatus", {})
    if playability.get("status") != "OK" or not playability.get("playableInEmbed", True):
        print(f"  [skip] {video_id}: not playable in embed ({playability.get('status')})", file=sys.stderr)
        return None

    details = player.get("videoDetails", {})
    duration = float(details.get("lengthSeconds") or 0)
    if duration < 35:
        print(f"  [skip] {video_id}: too short ({duration}s)", file=sys.stderr)
        return None

    track, kind = pick_japanese_caption_track(player)
    if not track:
        print(f"  [skip] {video_id}: no Japanese captions found", file=sys.stderr)
        return None

    events = fetch_caption_events(track["baseUrl"])
    sentences = merge_into_sentences(events)
    clips = slice_clips(sentences, duration)
    if not clips:
        print(f"  [skip] {video_id}: could not slice 30-60s clip from {len(sentences)} sentences", file=sys.stderr)
        return None

    return {
        "youtube_video_id": video_id,
        "youtube_url": f"https://www.youtube.com/watch?v={video_id}",
        "title": details.get("title") or oembed.get("title", ""),
        "channel_name": (channel_meta or {}).get("channel_name") or details.get("author") or oembed.get("author_name", ""),
        "channel_avatar_url": (channel_meta or {}).get("channel_avatar_url"),
        "video_duration_sec": duration,
        "caption_kind": kind,
        "clips": clips,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Discover Japanese YouTube videos and slice 30-60s clips.")
    parser.add_argument("--channels", nargs="*", default=[], help="YouTube channel handles (e.g. @JapanesewithShun)")
    parser.add_argument("--videos", nargs="*", default=[], help="Explicit YouTube video URLs or IDs")
    parser.add_argument("--max-per-channel", type=int, default=2, help="Max valid videos to collect per channel")
    parser.add_argument("--out", required=True, help="Output JSON file path")
    args = parser.parse_args()

    results: list[dict[str, Any]] = []

    for handle in args.channels:
        print(f"[channel] Discovering {handle}...", file=sys.stderr)
        try:
            ch = discover_channel(handle, max_videos=8)
        except Exception as exc:
            print(f"  [warn] Failed to discover {handle}: {exc}", file=sys.stderr)
            continue

        collected = 0
        for v in ch["videos"]:
            if collected >= args.max_per_channel:
                break
            print(f"  [check] {v['video_id']} - {v['title'][:50]}", file=sys.stderr)
            try:
                res = process_video(v["video_id"], ch)
                if res:
                    results.append(res)
                    collected += 1
                    print(f"  [ok] {v['video_id']}: {len(res['clips'])} clips ({res['caption_kind']})", file=sys.stderr)
            except Exception as exc:
                print(f"  [warn] {v['video_id']} failed: {exc}", file=sys.stderr)

    for vref in args.videos:
        try:
            vid = extract_video_id(vref)
            res = process_video(vid)
            if res:
                results.append(res)
        except Exception as exc:
            print(f"  [warn] {vref} failed: {exc}", file=sys.stderr)

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved {len(results)} videos ({sum(len(r['clips']) for r in results)} clips) to {out_path}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
