#!/usr/bin/env python3
"""Merge existing 6 precision clips + 50 enriched & acoustically snapped CC-BY clips into data/clips.json."""

import json
import re
from pathlib import Path
from typing import Any

ROOT = Path("/home/biladynabhan6/.gemini/antigravity/scratch/gravity-shorts-pwa")
EXISTING_PATH = ROOT / "data" / "clips.json"
SLICED_META_PATH = ROOT / "data" / "sliced_50_meta.json"
BATCH_DIR = ROOT / "data" / "batches"
SMALL_Y_RE = re.compile(r"[ゃゅょぁぃぅぇぉャュョァィゥェォ]")


def mora_weight(token: dict[str, Any]) -> float:
    if token["pos"] == "punct":
        if token["surface"] in ("、", ","):
            return 1.6
        if token["surface"] in ("。", "？", "！", "?", "!"):
            return 2.6
        return 0.0
    kana = token.get("reading") or token["surface"]
    base = SMALL_Y_RE.sub("", kana)
    m = max(len(base), 1)
    if token["pos"] == "particle" and m == 1:
        return 0.85
    return float(m)


def realign_sentence_tokens(sent: dict[str, Any], new_start: float, new_end: float) -> dict[str, Any]:
    """Re-distribute token timestamps inside acoustically snapped [new_start, new_end]."""
    tokens = sent["tokens"]
    weights = []
    for i, t in enumerate(tokens):
        trailing = t["pos"] == "punct" and i == len(tokens) - 1
        weights.append(0.0 if trailing else mora_weight(t))
    total_w = sum(weights) or 1.0
    dur = max(new_end - new_start, 0.2)

    cursor = new_start
    last_spoken = max((i for i, t in enumerate(tokens) if t["pos"] != "punct"), default=-1)
    new_tokens = []
    for i, t in enumerate(tokens):
        nt = dict(t)
        share = dur * (weights[i] / total_w)
        if nt["pos"] == "punct":
            nt["start"] = None
            nt["end"] = None
            cursor += share
        else:
            ts = round(cursor, 2)
            te = round(new_end if i == last_spoken else cursor + share, 2)
            if te < ts:
                te = ts
            nt["start"] = ts
            nt["end"] = te
            cursor += share
        new_tokens.append(nt)

    return {
        **sent,
        "start": round(new_start, 2),
        "end": round(new_end, 2),
        "tokens": new_tokens,
    }


def main() -> int:
    existing_data = json.loads(EXISTING_PATH.read_text(encoding="utf-8"))
    # Keep original 6 hand-verified clips
    base_clips = [c for c in existing_data["clips"] if not re.match(r"^clip_cc_\d{3}$", c["clip_id"])]
    print(f"Base precision clips kept: {len(base_clips)}")

    sliced_by_id: dict[str, dict[str, Any]] = {}
    if SLICED_META_PATH.exists():
        for sm in json.loads(SLICED_META_PATH.read_text(encoding="utf-8")):
            sliced_by_id[sm["clip_id"]] = sm

    enriched_new: list[dict[str, Any]] = []
    for b in range(1, 6):
        ep = BATCH_DIR / f"enriched_{b}.json"
        if not ep.exists():
            raise FileNotFoundError(f"Missing {ep}")
        raw = json.loads(ep.read_text(encoding="utf-8"))
        b_clips = raw.get("clips", raw) if isinstance(raw, dict) else raw
        enriched_new.extend(b_clips)

    merged_new: list[dict[str, Any]] = []
    skipped = []
    for clip in enriched_new:
        cid = clip["clip_id"]
        mp4 = ROOT / clip["video_url"].lstrip("./")
        if not (mp4.exists() and mp4.stat().st_size > 100_000):
            skipped.append(cid)
            continue

        # Snap sentence timestamps to 50ms acoustic islands if cue counts match
        sm = sliced_by_id.get(cid)
        if sm and len(sm.get("cues", [])) == len(clip.get("sentences", [])):
            clip = dict(clip)
            clip["sentences"] = [
                realign_sentence_tokens(sent, float(cue["start"]), float(cue["end"]))
                for sent, cue in zip(clip["sentences"], sm["cues"])
            ]
        merged_new.append(clip)

    if skipped:
        print(f"WARNING: Skipped {len(skipped)} clips missing MP4: {skipped}")

    all_clips = base_clips + merged_new
    payload = {"version": "3.0", "language_pair": "ja-id", "clips": all_clips}
    EXISTING_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Merged total {len(all_clips)} clips ({len(base_clips)} base + {len(merged_new)} new) -> {EXISTING_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
