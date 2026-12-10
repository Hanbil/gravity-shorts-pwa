#!/usr/bin/env python3
"""Validate curated Gravity-style Japanese short-video clips JSON against PRD schema."""

import json
import re
import sys
from pathlib import Path

KANJI_RE = re.compile(r"[\u4e00-\u9fff々〆ヵヶ]")
HIRAGANA_ONLY_RE = re.compile(r"^[\u3040-\u309fー・〜]+$")
VALID_POS = {"noun", "verb", "adj", "adverb", "particle", "aux", "interjection", "conj", "punct"}


def validate(path: Path) -> list[str]:
    """Return a list of validation errors; empty list means valid."""
    errors: list[str] = []
    data = json.loads(path.read_text(encoding="utf-8"))
    clips = data.get("clips", data) if isinstance(data, dict) else data
    if not isinstance(clips, list):
        return ["Top-level JSON must be a list or object with 'clips' array"]

    if len(clips) < 6:
        errors.append(f"Expected at least 6 clips, found {len(clips)}")

    seen_ids: set[str] = set()
    for c_idx, clip in enumerate(clips):
        cid = clip.get("clip_id", f"index:{c_idx}")
        if cid in seen_ids:
            errors.append(f"[{cid}] Duplicate clip_id")
        seen_ids.add(cid)

        for req in ("clip_id", "youtube_video_id", "youtube_url", "channel_name", "title", "start_sec", "end_sec", "duration_sec", "sentences"):
            if req not in clip or clip[req] in (None, ""):
                errors.append(f"[{cid}] Missing required field '{req}'")

        start_sec = float(clip.get("start_sec", 0))
        end_sec = float(clip.get("end_sec", 0))
        dur = float(clip.get("duration_sec", 0))
        if not (30.0 <= dur <= 60.0):
            errors.append(f"[{cid}] duration_sec={dur} must be between 30.0 and 60.0")
        if abs((end_sec - start_sec) - dur) >= 0.25:
            errors.append(f"[{cid}] end_sec - start_sec ({end_sec - start_sec:.2f}) != duration_sec ({dur})")

        sentences = clip.get("sentences", [])
        if not sentences:
            errors.append(f"[{cid}] sentences must not be empty")
            continue

        prev_sent_end = start_sec - 0.5
        for s_idx, sent in enumerate(sentences):
            sid = sent.get("id", f"s{s_idx}")
            s_start = float(sent.get("start", -1))
            s_end = float(sent.get("end", -1))
            if s_start < start_sec - 0.5 or s_end > end_sec + 0.5 or s_start >= s_end:
                errors.append(f"[{cid}/{sid}] Invalid sentence bounds {s_start}..{s_end} outside clip {start_sec}..{end_sec}")
            if s_start < prev_sent_end - 0.2:
                errors.append(f"[{cid}/{sid}] Sentence start {s_start} overlaps previous end {prev_sent_end}")
            prev_sent_end = s_end

            if not (sent.get("translation_id") or "").strip():
                errors.append(f"[{cid}/{sid}] Missing translation_id")

            text_ja = sent.get("text_ja", "")
            tokens = sent.get("tokens", [])
            if not tokens:
                errors.append(f"[{cid}/{sid}] tokens must not be empty")
                continue

            reconstructed = "".join(t.get("surface", "") for t in tokens)
            if re.sub(r"\s+", "", reconstructed) != re.sub(r"\s+", "", text_ja):
                errors.append(f"[{cid}/{sid}] Token surfaces '{reconstructed}' != text_ja '{text_ja}'")

            prev_tok_end = s_start - 0.1
            for t_idx, tok in enumerate(tokens):
                surf = tok.get("surface", "")
                pos = tok.get("pos")
                if pos not in VALID_POS:
                    errors.append(f"[{cid}/{sid}/t{t_idx}] Invalid pos '{pos}' on '{surf}'")
                    continue

                has_kanji = bool(KANJI_RE.search(surf))
                reading = tok.get("reading")
                if has_kanji:
                    if not reading or not HIRAGANA_ONLY_RE.match(reading):
                        errors.append(f"[{cid}/{sid}/t{t_idx}] Kanji token '{surf}' requires hiragana reading, got {reading!r}")
                else:
                    if reading is not None:
                        errors.append(f"[{cid}/{sid}/t{t_idx}] Non-kanji token '{surf}' must have reading=null, got {reading!r}")

                if pos == "punct":
                    continue

                for tf in ("lemma", "romaji", "gloss_id", "definition_id"):
                    if not (tok.get(tf) or "").strip():
                        errors.append(f"[{cid}/{sid}/t{t_idx}] Token '{surf}' missing '{tf}'")

                t_start = tok.get("start")
                t_end = tok.get("end")
                if t_start is None or t_end is None:
                    errors.append(f"[{cid}/{sid}/t{t_idx}] Token '{surf}' missing start/end")
                else:
                    t_start = float(t_start)
                    t_end = float(t_end)
                    if t_start > t_end or t_start < prev_tok_end - 0.15:
                        errors.append(f"[{cid}/{sid}/t{t_idx}] Token '{surf}' timestamps {t_start}..{t_end} out of order (prev {prev_tok_end})")
                    prev_tok_end = t_end

    return errors


def main() -> int:
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/home/biladynabhan6/.gemini/antigravity/scratch/gravity-shorts-pwa/data/clips.json")
    errors = validate(target)
    if errors:
        print(f"Validation FAILED with {len(errors)} error(s):", file=sys.stderr)
        for err in errors[:30]:
            print(" -", err, file=sys.stderr)
        return 1
    data = json.loads(target.read_text(encoding="utf-8"))
    clips = data.get("clips", data) if isinstance(data, dict) else data
    print(f"Validation PASSED: {len(clips)} clips, all schema/furigana/timestamp checks OK.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
