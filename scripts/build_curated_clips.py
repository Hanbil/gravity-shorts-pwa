#!/usr/bin/env python3
"""Build verbatim, acoustically phrase-locked data/clips.json (50ms RMS island alignment)."""

import json
import re
from pathlib import Path
from typing import Any

KANJI_RE = re.compile(r"[\u4e00-\u9fff々〆ヵヶ]")
SMALL_Y_RE = re.compile(r"[ゃゅょぁぃぅぇぉャュョァィゥェォ]")
KUMI_AVATAR = "https://yt3.ggpht.com/HZr8Nt8E-CF9pjwdgK-hzoWud3A2Sx3mbyMN7d7QhnygTMhw5dQY2ptQexuVLo0fqrGpIi1dog=s176-c-k-c0x00ffffff-no-rj"
SAKURA_AVATAR = "https://yt3.ggpht.com/sHs2tG92-EcHTSDvgwnBdmWswN6Zl_Hgo3ELodxyn7bFYUGIgHR_BdiKH8FuLrqYAMeKPCbS=s176-c-k-c0x00ffffff-no-rj"


def tok(
    surface: str,
    lemma: str | None = None,
    reading: str | None = None,
    romaji: str | None = None,
    pos: str = "noun",
    gloss_id: str | None = None,
    definition_id: str | None = None,
) -> dict[str, Any]:
    """Create a token dict; reading is enforced null unless surface has Kanji."""
    has_kanji = bool(KANJI_RE.search(surface))
    return {
        "surface": surface,
        "lemma": lemma or surface,
        "reading": reading if has_kanji else None,
        "romaji": None if pos == "punct" else romaji,
        "pos": pos,
        "gloss_id": None if pos == "punct" else gloss_id,
        "definition_id": None if pos == "punct" else definition_id,
    }


def punct(surface: str) -> dict[str, Any]:
    """Create a punctuation token."""
    return tok(surface=surface, lemma=surface, pos="punct")


def mora_weight(token: dict[str, Any]) -> float:
    """Estimate spoken mora weight inside an unbroken acoustic speech island."""
    if token["pos"] == "punct":
        if token["surface"] in ("、", ","):
            return 0.9
        if token["surface"] in ("。", "？", "！", "?", "!"):
            return 1.2
        return 0.0
    kana = token["reading"] or token["surface"]
    base = SMALL_Y_RE.sub("", kana)
    m = max(len(base), 1)
    if token["pos"] == "particle" and m == 1:
        return 0.85
    return float(m)


def align_island(start: float, end: float, tokens: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Distribute token timestamps strictly inside one measured acoustic speech island."""
    weights = []
    for i, t in enumerate(tokens):
        trailing = t["pos"] == "punct" and i == len(tokens) - 1
        weights.append(0.0 if trailing else mora_weight(t))
    total_w = sum(weights) or 1.0
    dur = max(end - start, 0.12)

    cursor = start
    result = [dict(t) for t in tokens]
    last_spoken = max((i for i, t in enumerate(tokens) if t["pos"] != "punct"), default=-1)
    for i, t in enumerate(result):
        share = dur * (weights[i] / total_w)
        if t["pos"] == "punct":
            t["start"] = None
            t["end"] = None
            cursor += share
        else:
            t_start = round(cursor, 2)
            t_end = round(end if i == last_spoken else cursor + share, 2)
            if t_end < t_start:
                t_end = t_start
            t["start"] = t_start
            t["end"] = t_end
            cursor += share
    return result


def make_locked_sentence(
    sid: str,
    translation_id: str,
    islands: list[tuple[float, float, list[dict[str, Any]]]],
) -> dict[str, Any]:
    """Build a sentence whose sub-phrases are acoustically pinned to exact 50ms islands."""
    all_tokens: list[dict[str, Any]] = []
    for seg_start, seg_end, toks in islands:
        all_tokens.extend(align_island(seg_start, seg_end, toks))
    text_ja = "".join(t["surface"] for t in all_tokens)
    sent_start = round(islands[0][0], 2)
    sent_end = round(islands[-1][1], 2)
    return {
        "id": sid,
        "start": sent_start,
        "end": sent_end,
        "text_ja": text_ja,
        "translation_id": translation_id,
        "tokens": all_tokens,
    }


CURATED_CLIPS: list[dict[str, Any]] = [
    # ==================== CLIP 1: clip_cc_kumi_morning_01.mp4 ====================
    {
        "clip_id": "clip_cc_kumi_morning_01",
        "youtube_video_id": "elgcH-xnqKQ",
        "youtube_url": "https://www.youtube.com/watch?v=elgcH-xnqKQ",
        "video_url": "./videos/clip_cc_kumi_morning_01.mp4",
        "license": "CC BY 3.0",
        "license_url": "https://creativecommons.org/licenses/by/3.0/",
        "channel_name": "peko peko vlog",
        "channel_avatar_url": KUMI_AVATAR,
        "title": "Pagi Guru Bahasa Jepang: Masak Sarapan Natto & Miso",
        "level": "N4",
        "source_start_sec": 79.2,
        "source_end_sec": 122.44,
        "start_sec": 0.0,
        "end_sec": 43.24,
        "duration_sec": 43.24,
        "status": "published",
        "sentences": [
            make_locked_sentence(
                "s1",
                "Nah, hari ini pelajaran pertamaku mulai jam 9.30 lho.",
                [
                    (0.35, 1.15, [
                        tok("で", "で", None, "de", "conj", "nah", "lalu; nah"),
                        punct("、"),
                        tok("今日", "今日", "きょう", "kyō", "noun", "hari ini", "hari ini"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                    ]),
                    (1.65, 3.10, [
                        tok("一番", "一番", "いちばん", "ichiban", "adverb", "paling", "nomor satu; paling"),
                        tok("最初", "最初", "さいしょ", "saisho", "noun", "pertama", "awal; pertama"),
                        tok("の", "の", None, "no", "particle", "yang", "partikel penghubung"),
                        tok("レッスン", "レッスン", None, "ressun", "noun", "kelas", "pelajaran; kelas"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                    ]),
                    (3.25, 5.55, [
                        tok("9時半", "9時半", "くじはん", "kuji han", "noun", "jam 9.30", "pukul setengah sepuluh"),
                        tok("から", "から", None, "kara", "particle", "mulai", "mulai dari"),
                        tok("ある", "ある", None, "aru", "verb", "ada", "ada (jadwal)"),
                        tok("んですね", "んですね", None, "n desu ne", "aux", "lho ya", "penjelas ramah"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s2",
                "Mulai pukul 9.30 pagi.",
                [
                    (5.85, 7.75, [
                        tok("朝", "朝", "あさ", "asa", "noun", "pagi", "pagi hari"),
                        tok("の", "の", None, "no", "particle", "pada", "partikel penghubung"),
                        tok("9時30分", "9時30分", "くじさんじゅっぷん", "kuji sanjuppun", "noun", "jam 9.30", "pukul 9 lewat 30 menit"),
                        tok("から", "から", None, "kara", "particle", "mulai", "mulai dari"),
                        tok("あります", "ある", None, "arimasu", "verb", "ada", "ada (sopan dari ある)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s3",
                "Jadi karena masih ada sekitar 30 menit lagi,",
                [
                    (8.15, 8.55, [
                        tok("で", "で", None, "de", "conj", "jadi", "lalu; jadi"),
                        punct("、"),
                    ]),
                    (8.90, 10.80, [
                        tok("あと", "あと", None, "ato", "adverb", "tersisa", "masih tersisa"),
                        tok("30分", "30分", "さんじゅっぷん", "sanjuppun", "noun", "30 menit", "tiga puluh menit"),
                        tok("くらい", "くらい", None, "kurai", "particle", "sekitar", "kira-kira; sekitar"),
                        tok("ある", "ある", None, "aru", "verb", "ada", "ada"),
                        tok("ので", "ので", None, "node", "particle", "karena", "karena"),
                        punct("、"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s4",
                "Aku tipe orang yang tak kuat menjalani hari kalau tanpa sarapan,",
                [
                    (11.20, 13.05, [
                        tok("私", "私", "わたし", "watashi", "noun", "aku", "saya; aku"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("ね", "ね", None, "ne", "particle", "nih", "partikel pengakrab"),
                        punct("、"),
                        tok("朝ご飯", "朝ご飯", "あさごはん", "asagohan", "noun", "sarapan", "makan pagi; sarapan"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                        tok("ないと", "ない", None, "nai to", "aux", "kalau tak ada", "jika tidak ada"),
                    ]),
                    (13.25, 14.85, [
                        tok("ちょっと", "ちょっと", None, "chotto", "adverb", "agak", "sedikit; agak"),
                        tok("やっていけない", "やっていく", None, "yatte ikenai", "verb", "tak kuat jalan", "tidak sanggup bertahan (やっていく)"),
                        tok("人間", "人間", "にんげん", "ningen", "noun", "tipe orang", "manusia; tipe orang"),
                        tok("なので", "なので", None, "nanode", "particle", "karena", "karena merupakan"),
                        punct("、"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s5",
                "Mulai sekarang aku mau membuat sarapan.",
                [
                    (15.15, 16.50, [
                        tok("今から", "今から", "いまから", "ima kara", "adverb", "mulai sekarang", "mulai sekarang"),
                        tok("朝ご飯", "朝ご飯", "あさごはん", "asagohan", "noun", "sarapan", "sarapan"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                    ]),
                    (16.65, 17.60, [
                        tok("作っていきたい", "作る", "つくっていきたい", "tsukutte ikitai", "verb", "ingin buat", "ingin mulai membuat (作る)"),
                        tok("と思います", "と思う", "とおもいます", "to omoimasu", "verb", "berencana", "saya berencana (と思う)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s6",
                "Emm, dapurku apa adanya banget seperti ini, mohon dimaklumi ya.",
                [
                    (18.25, 18.75, [
                        tok("えっと", "えっと", None, "etto", "interjection", "emm", "kata jeda berpikir"),
                        punct("、"),
                    ]),
                    (19.10, 20.55, [
                        tok("こんな", "こんな", None, "konna", "adj", "seperti ini", "seperti ini"),
                        tok("感じ", "感じ", "かんじ", "kanji", "noun", "tampilannya", "kesan; tampilan"),
                        tok("で", "で", None, "de", "particle", "dengan", "dengan"),
                        tok("すごい", "すごい", None, "sugoi", "adj", "sangat", "sangat; luar biasa"),
                        tok("生活感", "生活感", "せいかつかん", "seikatsukan", "noun", "kesan keseharian", "nuansa keseharian rumah"),
                    ]),
                    (20.70, 21.85, [
                        tok("丸出し", "丸出し", "まるだし", "marudashi", "noun", "apa adanya", "terbuka apa adanya"),
                        tok("の", "の", None, "no", "particle", "yang", "partikel penghubung"),
                        tok("キッチン", "キッチン", None, "kitchin", "noun", "dapur", "dapur"),
                        tok("なんですが", "なんですが", None, "nan desu ga", "aux", "memang sih", "penghalus sopan"),
                        punct("、"),
                    ]),
                    (21.85, 22.85, [
                        tok("お許しください", "許す", "おゆるしください", "oyurushi kudasai", "verb", "mohon maklumi", "mohon dimaklumi (許す)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s7",
                "Sarapan hari ini, aku mau makan nasi, natto, dan sup miso.",
                [
                    (23.05, 24.40, [
                        tok("今日", "今日", "きょう", "kyō", "noun", "hari ini", "hari ini"),
                        tok("の", "の", None, "no", "particle", "untuk", "partikel penghubung"),
                        tok("朝ご飯", "朝ご飯", "あさごはん", "asagohan", "noun", "sarapan", "sarapan"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        punct("、"),
                    ]),
                    (24.95, 26.50, [
                        tok("ご飯", "ご飯", "ごはん", "gohan", "noun", "nasi", "nasi"),
                        tok("と", "と", None, "to", "particle", "dan", "dan"),
                        punct("、"),
                    ]),
                    (27.20, 28.25, [
                        tok("納豆", "納豆", "なっとう", "nattō", "noun", "natto", "kedelai fermentasi (natto)"),
                        tok("と", "と", None, "to", "particle", "dan", "dan"),
                        punct("、"),
                    ]),
                    (28.50, 31.85, [
                        tok("お味噌汁", "味噌汁", "おみそしる", "omiso-shiru", "noun", "sup miso", "sup miso"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("食べたい", "食べる", "たべたい", "tabetai", "verb", "ingin makan", "ingin makan (食べる)"),
                        tok("と思います", "と思う", "とおもいます", "to omoimasu", "verb", "berencana", "saya berencana"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s8",
                "Aku merebus air panas untuk sup miso.",
                [
                    (32.10, 34.90, [
                        tok("お味噌汁", "味噌汁", "おみそしる", "omiso-shiru", "noun", "sup miso", "sup miso"),
                        tok("用", "用", "よう", "yō", "noun", "untuk", "khusus untuk"),
                        tok("の", "の", None, "no", "particle", "yang", "partikel penghubung"),
                        tok("お湯", "お湯", "おゆ", "oyu", "noun", "air panas", "air panas"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("沸かします", "沸かす", "わかします", "wakashimasu", "verb", "merebus", "mendidihkan air (沸かす)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s9",
                "Boil water, merebus air panas. Ya, lalu...",
                [
                    (35.85, 36.85, [
                        tok("boil water", "boil water", None, "boil water", "noun", "rebus air (EN)", "istilah bahasa Inggris: merebus air"),
                        punct("、"),
                    ]),
                    (37.00, 39.50, [
                        tok("お湯", "お湯", "おゆ", "oyu", "noun", "air panas", "air panas"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("沸かします", "沸かす", "わかします", "wakashimasu", "verb", "merebus", "mendidihkan air (沸かす)"),
                        punct("。"),
                    ]),
                    (39.75, 40.55, [
                        tok("はい", "はい", None, "hai", "interjection", "ya", "iya; oke"),
                        punct("。"),
                    ]),
                    (40.70, 42.10, [
                        tok("で", "で", None, "de", "conj", "lalu", "lalu; selanjutnya"),
                        punct("、"),
                    ]),
                ],
            ),
        ],
    },
    # ==================== CLIP 2: clip_cc_kumi_park_02.mp4 ====================
    {
        "clip_id": "clip_cc_kumi_park_02",
        "youtube_video_id": "_MBWAoSS6SU",
        "youtube_url": "https://www.youtube.com/watch?v=_MBWAoSS6SU",
        "video_url": "./videos/clip_cc_kumi_park_02.mp4",
        "license": "CC BY 3.0",
        "license_url": "https://creativecommons.org/licenses/by/3.0/",
        "channel_name": "peko peko vlog",
        "channel_avatar_url": KUMI_AVATAR,
        "title": "Kuis Kosakata Taman Bermain: Perosotan & Ayunan",
        "level": "N5-N4",
        "source_start_sec": 156.0,
        "source_end_sec": 211.97,
        "start_sec": 0.0,
        "end_sec": 55.97,
        "duration_sec": 55.97,
        "status": "published",
        "sentences": [
            make_locked_sentence(
                "s1",
                "Pertama, apakah kamu tahu nama wahana bermain ini?",
                [
                    (0.35, 2.25, [
                        tok("まずは", "まず", None, "mazu wa", "adverb", "pertama-tama", "pertama-tama"),
                        tok("こちら", "こちら", None, "kochira", "noun", "yang ini", "ini (sopan)"),
                        tok("の", "の", None, "no", "particle", "milik", "partikel penghubung"),
                        tok("遊具", "遊具", "ゆうぐ", "yūgu", "noun", "wahana bermain", "alat permainan taman"),
                        punct("、"),
                    ]),
                    (2.35, 3.65, [
                        tok("何", "何", "なん", "nan", "noun", "apa", "apa"),
                        tok("というか", "と言う", None, "to iu ka", "verb", "disebut apa", "disebut apa"),
                        tok("知っています", "知る", "しっています", "shitte imasu", "verb", "tahu", "tahu (知る)"),
                        tok("か", "か", None, "ka", "particle", "apakah", "partikel tanya"),
                        punct("？"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s2",
                "Tiga, dua, satu!",
                [
                    (4.25, 4.75, [
                        tok("三", "三", "さん", "san", "noun", "tiga (3)", "angka tiga"),
                        punct("、"),
                    ]),
                    (5.05, 5.55, [
                        tok("二", "二", "に", "ni", "noun", "dua (2)", "angka dua"),
                        punct("、"),
                    ]),
                    (5.85, 6.35, [
                        tok("一", "一", "いち", "ichi", "noun", "satu (1)", "angka satu"),
                        punct("！"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s3",
                "Ya, yang ini disebut perosotan (suberidai).",
                [
                    (6.65, 7.10, [
                        tok("はい", "はい", None, "hai", "interjection", "ya", "iya; betul"),
                        punct("、"),
                    ]),
                    (7.40, 7.85, [
                        tok("こちら", "こちら", None, "kochira", "noun", "yang ini", "ini (sopan)"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                    ]),
                    (7.90, 8.75, [
                        tok("滑り台", "滑り台", "すべりだい", "suberidai", "noun", "perosotan", "perosotan taman bermain"),
                    ]),
                    (8.85, 10.15, [
                        tok("と", "と", None, "to", "particle", "sebagai", "partikel sebutan"),
                        tok("呼ばれます", "呼ぶ", "よばれます", "yobaremasu", "verb", "disebut", "disebut (pasif 呼ぶ)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s4",
                "Berikutnya adalah wahana ini. Tahukah kamu namanya?",
                [
                    (11.10, 11.65, [
                        tok("次", "次", "つぎ", "tsugi", "noun", "berikutnya", "berikutnya"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                    ]),
                    (12.00, 13.40, [
                        tok("こちら", "こちら", None, "kochira", "noun", "yang ini", "ini (sopan)"),
                        tok("の", "の", None, "no", "particle", "dari", "partikel penghubung"),
                        tok("遊具", "遊具", "ゆうぐ", "yūgu", "noun", "wahana bermain", "alat permainan taman"),
                        tok("です", "だ", None, "desu", "aux", "adalah", "kopula sopan"),
                        punct("。"),
                    ]),
                    (14.40, 15.75, [
                        tok("これ", "これ", None, "kore", "noun", "ini", "ini"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("何", "何", "なん", "nan", "noun", "apa", "apa"),
                        tok("というか", "と言う", None, "to iu ka", "verb", "disebut apa", "disebut apa"),
                    ]),
                    (15.95, 16.85, [
                        tok("知っています", "知る", "しっています", "shitte imasu", "verb", "tahu", "tahu (知る)"),
                        tok("か", "か", None, "ka", "particle", "apakah", "partikel tanya"),
                        punct("？"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s5",
                "Tiga, dua, satu!",
                [
                    (17.55, 18.05, [
                        tok("三", "三", "さん", "san", "noun", "tiga (3)", "angka tiga"),
                        punct("、"),
                    ]),
                    (18.45, 18.95, [
                        tok("二", "二", "に", "ni", "noun", "dua (2)", "angka dua"),
                        punct("、"),
                    ]),
                    (19.30, 19.80, [
                        tok("一", "一", "いち", "ichi", "noun", "satu (1)", "angka satu"),
                        punct("！"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s6",
                "Ya, wahana ini disebut ayunan (buranko). Ayunan.",
                [
                    (20.60, 21.10, [
                        tok("はい", "はい", None, "hai", "interjection", "ya", "ya"),
                        punct("、"),
                    ]),
                    (21.35, 22.55, [
                        tok("こちら", "こちら", None, "kochira", "noun", "ini", "ini"),
                        tok("の", "の", None, "no", "particle", "dari", "partikel penghubung"),
                        tok("遊具", "遊具", "ゆうぐ", "yūgu", "noun", "wahana", "alat bermain"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                    ]),
                    (23.05, 23.90, [
                        tok("ブランコ", "ブランコ", None, "buranko", "noun", "ayunan", "ayunan"),
                    ]),
                    (23.95, 24.90, [
                        tok("と", "と", None, "to", "particle", "sebagai", "partikel sebutan"),
                        tok("呼ばれます", "呼ぶ", "よばれます", "yobaremasu", "verb", "disebut", "disebut (呼ぶ)"),
                        punct("。"),
                    ]),
                    (25.05, 26.45, [
                        tok("ブランコ", "ブランコ", None, "buranko", "noun", "ayunan", "ayunan"),
                        tok("です", "だ", None, "desu", "aux", "adalah", "kopula sopan"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s7",
                "Ya, hari ini seperti biasa kakak perempuanku hadir sebagai bintang tamu spesial.",
                [
                    (26.80, 28.40, [
                        tok("はい", "はい", None, "hai", "interjection", "ya", "ya"),
                        punct("、"),
                        tok("今日", "今日", "きょう", "kyō", "noun", "hari ini", "hari ini"),
                        tok("も", "も", None, "mo", "particle", "juga", "juga"),
                        tok("安定に", "安定", "あんていに", "antei ni", "adverb", "seperti biasa", "konsisten; seperti biasa"),
                    ]),
                    (28.50, 29.70, [
                        tok("私", "私", "わたし", "watashi", "noun", "aku", "saya; aku"),
                        tok("の", "の", None, "no", "particle", "milik", "partikel kepemilikan"),
                        tok("姉", "姉", "あね", "ane", "noun", "kakak perempuan", "kakak perempuan"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                    ]),
                    (29.90, 31.25, [
                        tok("スペシャルゲスト", "スペシャルゲスト", None, "supesharu gesuto", "noun", "tamu spesial", "bintang tamu spesial"),
                        tok("として", "として", None, "to shite", "particle", "sebagai", "sebagai"),
                    ]),
                    (31.35, 32.60, [
                        tok("来てくれています", "来る", "きてくれています", "kite kurete imasu", "verb", "datang menemani", "berkenan datang (来る + てくれる)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s8",
                "Berikutnya wahana ini. Tahukah kamu apa namanya?",
                [
                    (33.30, 33.80, [
                        tok("次", "次", "つぎ", "tsugi", "noun", "berikutnya", "selanjutnya"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                    ]),
                    (33.85, 35.20, [
                        tok("こちら", "こちら", None, "kochira", "noun", "yang ini", "ini"),
                        tok("の", "の", None, "no", "particle", "dari", "partikel penghubung"),
                        tok("遊具", "遊具", "ゆうぐ", "yūgu", "noun", "wahana", "alat bermain"),
                        tok("です", "だ", None, "desu", "aux", "adalah", "kopula sopan"),
                        punct("。"),
                    ]),
                    (35.75, 37.20, [
                        tok("これ", "これ", None, "kore", "noun", "ini", "ini"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("何", "何", "なん", "nan", "noun", "apa", "apa"),
                        tok("というか", "と言う", None, "to iu ka", "verb", "disebut apa", "disebut apa"),
                    ]),
                    (37.30, 38.20, [
                        tok("知っています", "知る", "しっています", "shitte imasu", "verb", "tahu", "tahu"),
                        tok("か", "か", None, "ka", "particle", "apakah", "partikel tanya"),
                        punct("？"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s9",
                "Yang ini susah ya. Wahana ini disebut monkey bars (untei).",
                [
                    (39.75, 41.00, [
                        tok("これ", "これ", None, "kore", "noun", "ini", "ini"),
                        tok("難しい", "難しい", "むずかしい", "muzukashii", "adj", "sulit", "sulit; susah"),
                        tok("ですね", "ですね", None, "desu ne", "aux", "ya kan", "penegas sopan"),
                        punct("。"),
                    ]),
                    (41.50, 42.80, [
                        tok("こちら", "こちら", None, "kochira", "noun", "yang ini", "ini"),
                        tok("の", "の", None, "no", "particle", "dari", "partikel penghubung"),
                        tok("遊具", "遊具", "ゆうぐ", "yūgu", "noun", "wahana", "alat bermain"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                    ]),
                    (43.20, 44.15, [
                        tok("うんてい", "うんてい", None, "untei", "noun", "monkey bars", "palang panjat bergelantung"),
                    ]),
                    (44.40, 45.50, [
                        tok("と", "と", None, "to", "particle", "sebagai", "partikel sebutan"),
                        tok("呼びます", "呼ぶ", "よびます", "yobimasu", "verb", "menyebut", "menyebut (呼ぶ)"),
                        punct("。"),
                    ]),
                    (45.65, 46.65, [
                        tok("うんてい", "うんてい", None, "untei", "noun", "monkey bars", "palang bergelantung"),
                        tok("です", "だ", None, "desu", "aux", "adalah", "kopula sopan"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s10",
                "Dulu aku sering bermain memakai palang ini.",
                [
                    (46.95, 47.65, [
                        tok("私", "私", "わたし", "watashi", "noun", "aku", "saya; aku"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                    ]),
                    (47.70, 48.10, [
                        tok("昔", "昔", "むかし", "mukashi", "noun", "dulu", "masa lalu; dulu"),
                        punct("、"),
                    ]),
                    (48.15, 49.75, [
                        tok("よく", "よく", None, "yoku", "adverb", "sering", "sering kali"),
                        tok("この", "この", None, "kono", "adj", "ini", "ini"),
                        tok("うんてい", "うんてい", None, "untei", "noun", "monkey bars", "palang bergelantung"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                    ]),
                    (50.15, 52.15, [
                        tok("使って", "使う", "つかって", "tsukatte", "verb", "memakai", "menggunakan (使う)"),
                        tok("遊んでいました", "遊ぶ", "あそんでいました", "asonde imashita", "verb", "bermain", "bermain (遊ぶ)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s11",
                "Saking sering main palang, tanganku sering kapalan.",
                [
                    (52.55, 53.80, [
                        tok("うんてい", "うんてい", None, "untei", "noun", "monkey bars", "palang bergelantung"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("しすぎて", "する", None, "shisugite", "verb", "terlalu sering", "melakukan berlebihan"),
                        punct("、"),
                    ]),
                    (53.95, 54.50, [
                        tok("よく", "よく", None, "yoku", "adverb", "sering", "sering kali"),
                    ]),
                    (54.75, 55.85, [
                        tok("手", "手", "て", "te", "noun", "tangan", "tangan"),
                        tok("に", "に", None, "ni", "particle", "di", "pada / di"),
                        tok("豆", "豆", "まめ", "mame", "noun", "kapalan / lepuh", "lepuh atau kapalan di tangan"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                    ]),
                ],
            ),
        ],
    },
    # ==================== CLIP 3: clip_cc_kumi_dentist_03.mp4 ====================
    {
        "clip_id": "clip_cc_kumi_dentist_03",
        "youtube_video_id": "u2G04wHzcx8",
        "youtube_url": "https://www.youtube.com/watch?v=u2G04wHzcx8",
        "video_url": "./videos/clip_cc_kumi_dentist_03.mp4",
        "license": "CC BY 3.0",
        "license_url": "https://creativecommons.org/licenses/by/3.0/",
        "channel_name": "peko peko vlog",
        "channel_avatar_url": KUMI_AVATAR,
        "title": "Takut Telepon Dokter Gigi Karena Gigi Bungsu",
        "level": "N3",
        "source_start_sec": 17.07,
        "source_end_sec": 60.83,
        "start_sec": 0.0,
        "end_sec": 43.76,
        "duration_sec": 43.76,
        "status": "published",
        "sentences": [
            make_locked_sentence(
                "s1",
                "Ya kan, cepat banget ya.",
                [
                    (0.05, 0.45, [
                        tok("ね", "ね", None, "ne", "particle", "ya kan", "partikel penegas"),
                        punct("、"),
                    ]),
                    (0.65, 1.55, [
                        tok("早い", "早い", "はやい", "hayai", "adj", "cepat", "cepat berlalu"),
                        tok("ね", "ね", None, "ne", "particle", "ya", "ya"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s2",
                "Karena ulang tahunku juga di Februari, bulan ini aku super bersemangat.",
                [
                    (1.70, 3.05, [
                        tok("私", "私", "わたし", "watashi", "noun", "aku", "saya; aku"),
                        tok("の", "の", None, "no", "particle", "milik", "partikel kepemilikan"),
                        tok("誕生日", "誕生日", "たんじょうび", "tanjōbi", "noun", "ulang tahun", "hari ulang tahun"),
                        tok("も", "も", None, "mo", "particle", "juga", "juga"),
                    ]),
                    (3.45, 5.10, [
                        tok("2月", "2月", "にがつ", "nigatsu", "noun", "Februari", "bulan Februari"),
                        tok("に", "に", None, "ni", "particle", "di", "partikel waktu"),
                        tok("ある", "ある", None, "aru", "verb", "ada", "jatuh pada; ada"),
                        tok("ので", "ので", None, "node", "particle", "karena", "karena"),
                        punct("、"),
                        tok("ちょっと", "ちょっと", None, "chotto", "adverb", "agak", "sedikit; agak"),
                        tok("今月", "今月", "こんげつ", "kongetsu", "noun", "bulan ini", "bulan ini"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                    ]),
                    (5.15, 7.10, [
                        tok("すごい", "すごい", None, "sugoi", "adverb", "sangat", "sangat; luar biasa"),
                        tok("ワクワク", "ワクワク", None, "wakuwaku", "adverb", "bersemangat", "deg-degan antusias"),
                        tok("してる", "する", None, "shiteru", "verb", "merasa", "sedang merasa"),
                        tok("んですけど", "んですけど", None, "n desu kedo", "aux", "sih", "penghubung pengantar"),
                        punct("、"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s3",
                "Baru-baru ini aku akhirnya menelepon dokter gigi yang lama kutunda.",
                [
                    (7.45, 8.25, [
                        tok("私", "私", "わたし", "watashi", "noun", "aku", "saya; aku"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("最近", "最近", "さいきん", "saikin", "noun", "baru-baru ini", "akhir-akhir ini"),
                        punct("、"),
                    ]),
                    (8.55, 10.95, [
                        tok("ずっと", "ずっと", None, "zutto", "adverb", "dari dulu", "sejak lama"),
                        tok("電話したくなくて", "電話する", "でんわしたくなくて", "denwa shitakunakute", "verb", "tak mau telepon", "tidak ingin menelepon"),
                        tok("渋ってた", "渋る", "しぶってた", "shibutteta", "verb", "menunda", "enggan; ragu-ragu (渋る)"),
                    ]),
                    (11.45, 14.35, [
                        tok("歯医者さん", "歯医者", "はいしゃさん", "haisha-san", "noun", "dokter gigi", "dokter gigi / klinik gigi"),
                        tok("に", "に", None, "ni", "particle", "ke", "ke"),
                        tok("電話", "電話", "でんわ", "denwa", "noun", "telepon", "telepon"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("しました", "する", None, "shimashita", "verb", "melakukan", "melakukan (lampau する)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s4",
                "Emm aku punya gigi bungsu yang tumbuh dan belum dicabut.",
                [
                    (14.90, 15.25, [
                        tok("えっと", "えっと", None, "etto", "interjection", "emm", "jeda bicara"),
                        punct("、"),
                    ]),
                    (15.70, 17.50, [
                        tok("私", "私", "わたし", "watashi", "noun", "aku", "saya; aku"),
                        tok("親知らず", "親知らず", "おやしらず", "oyashirazu", "noun", "gigi bungsu", "gigi geraham bungsu"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                        tok("ね", "ね", None, "ne", "particle", "nih", "partikel pengakrab"),
                        tok("生えてて", "生える", "はえてて", "haetete", "verb", "tumbuh", "sedang tumbuh (生える)"),
                    ]),
                    (17.55, 19.50, [
                        tok("まだ", "まだ", None, "mada", "adverb", "belum", "masih; belum"),
                        tok("抜いてなくて", "抜く", "ぬいてなくて", "nuitenakute", "verb", "belum dicabut", "belum mencabut (抜く)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s5",
                "Nah, gigi bungsu itu ingin kucabut sebelum pergi ke Amerika.",
                [
                    (19.65, 21.10, [
                        tok("で", "で", None, "de", "conj", "nah", "lalu; nah"),
                        punct("、"),
                        tok("その", "その", None, "sono", "adj", "itu", "itu"),
                        tok("親知らず", "親知らず", "おやしらず", "oyashirazu", "noun", "gigi bungsu", "gigi bungsu"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                    ]),
                    (21.45, 22.85, [
                        tok("アメリカ", "アメリカ", None, "Amerika", "noun", "Amerika", "Amerika Serikat"),
                        tok("に", "に", None, "ni", "particle", "ke", "ke"),
                        tok("行く", "行く", "いく", "iku", "verb", "pergi", "pergi"),
                        tok("までに", "までに", None, "made ni", "particle", "sebelum", "paling lambat sebelum"),
                        punct("、"),
                    ]),
                    (23.55, 24.55, [
                        tok("抜きたい", "抜く", "ぬきたい", "nukitai", "verb", "ingin cabut", "ingin mencabut (抜く)"),
                        tok("んですけど", "んですけど", None, "n desu kedo", "aux", "sih", "penghalus"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s6",
                "Saking penakutnya, menelepon saja seram banget, kutunda terus.",
                [
                    (25.00, 26.55, [
                        tok("もう", "もう", None, "mō", "adverb", "sungguh", "sudah; benar-benar"),
                        tok("怖がりすぎて", "怖がる", "こわがりすぎて", "kowagarisugite", "verb", "terlalu takut", "terlalu penakut (怖がる + すぎる)"),
                        punct("、"),
                        tok("ちょっと", "ちょっと", None, "chotto", "adverb", "agak", "agak"),
                        tok("電話かける", "電話をかける", "でんわかける", "denwa kakeru", "verb", "menelepon", "melakukan panggilan"),
                        tok("の", "の", None, "no", "particle", "hal", "nominalizer"),
                        tok("も", "も", None, "mo", "particle", "bahkan", "juga; bahkan"),
                    ]),
                    (26.60, 28.25, [
                        tok("めっちゃ", "めっちゃ", None, "metcha", "adverb", "banget", "sangat (kasual)"),
                        tok("怖くて", "怖い", "こわくて", "kowakute", "adj", "seram", "menakutkan (怖い)"),
                        punct("、"),
                        tok("渋ってて", "渋る", "しぶってて", "shibuttete", "verb", "menunda", "enggan; ragu-ragu"),
                        tok("ずっと", "ずっと", None, "zutto", "adverb", "terus", "terus-menerus"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s7",
                "Tapi akhirnya tempo hari aku berhasil telepon dokter gigi dan buat janji,",
                [
                    (28.50, 29.40, [
                        tok("でも", "でも", None, "demo", "conj", "tapi", "tetapi"),
                        punct("、"),
                        tok("やっと", "やっと", None, "yatto", "adverb", "akhirnya", "akhirnya"),
                    ]),
                    (29.70, 31.60, [
                        tok("この前", "この前", "このまえ", "kono mae", "noun", "tempo hari", "tempo hari"),
                        punct("、"),
                        tok("歯医者さん", "歯医者", "はいしゃさん", "haisha-san", "noun", "dokter gigi", "dokter gigi"),
                        tok("に", "に", None, "ni", "particle", "ke", "ke"),
                        tok("電話", "電話", "でんわ", "denwa", "noun", "telepon", "telepon"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("して", "する", None, "shite", "verb", "melakukan", "melakukan (-te する)"),
                    ]),
                    (31.75, 32.95, [
                        tok("予約", "予約", "よやく", "yoyaku", "noun", "janji temu", "janji temu"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("取って", "取る", "とって", "totte", "verb", "membuat", "membuat janji (取る)"),
                        punct("、"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s8",
                "Nanti ada jadwal ke dokter gigi itu, takut banget deh.",
                [
                    (33.25, 34.25, [
                        tok("今度", "今度", "こんど", "kondo", "noun", "nanti", "nanti; sebentar lagi"),
                        tok("その", "その", None, "sono", "adj", "itu", "itu"),
                        tok("歯医者さん", "歯医者", "はいしゃさん", "haisha-san", "noun", "dokter gigi", "dokter gigi"),
                        tok("に", "に", None, "ni", "particle", "ke", "ke"),
                    ]),
                    (34.35, 36.00, [
                        tok("行く", "行く", "いく", "iku", "verb", "pergi", "pergi"),
                        tok("予約", "予約", "よやく", "yoyaku", "noun", "jadwal", "janji temu"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                        tok("ある", "ある", None, "aru", "verb", "ada", "ada"),
                        tok("んですけど", "んですけど", None, "n desu kedo", "aux", "tapi sih", "penghubung"),
                        punct("、"),
                    ]),
                    (37.25, 38.50, [
                        tok("めっちゃ", "めっちゃ", None, "metcha", "adverb", "banget", "sangat (kasual)"),
                        tok("怖い", "怖い", "こわい", "kowai", "adj", "takut", "menakutkan; takut"),
                        tok("です", "だ", None, "desu", "aux", "sopan", "kopula sopan"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s9",
                "Gigi bungsu itu, kalian pernah mencabutnya tidak ya?",
                [
                    (39.15, 39.65, [
                        tok("あの", "あの", None, "ano", "interjection", "emm", "kata pengantar"),
                        punct("、"),
                    ]),
                    (39.95, 40.75, [
                        tok("親知らず", "親知らず", "おやしらず", "oyashirazu", "noun", "gigi bungsu", "gigi bungsu"),
                        punct("、"),
                    ]),
                    (40.85, 43.65, [
                        tok("皆さん", "皆さん", "みなさん", "minasan", "noun", "kalian semua", "semuanya"),
                        tok("抜いた", "抜く", "ぬいた", "nuita", "verb", "pernah cabut", "mencabut (lampau 抜く)"),
                        tok("事", "事", "こと", "koto", "noun", "pengalaman", "pengalaman"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                        tok("ありますか", "ある", None, "arimasu ka", "verb", "apakah ada", "apakah pernah"),
                        tok("ね", "ね", None, "ne", "particle", "ya", "ya"),
                        punct("？"),
                    ]),
                ],
            ),
        ],
    },
    # ==================== CLIP 4: clip_cc_kumi_lunch_04.mp4 ====================
    {
        "clip_id": "clip_cc_kumi_lunch_04",
        "youtube_video_id": "F-5s6p_dmgk",
        "youtube_url": "https://www.youtube.com/watch?v=F-5s6p_dmgk",
        "video_url": "./videos/clip_cc_kumi_lunch_04.mp4",
        "license": "CC BY 3.0",
        "license_url": "https://creativecommons.org/licenses/by/3.0/",
        "channel_name": "peko peko vlog",
        "channel_avatar_url": KUMI_AVATAR,
        "title": "Makan Siang Cepat Sebelum Mengajar & Ganti Nail Art",
        "level": "N4-N3",
        "source_start_sec": 188.04,
        "source_end_sec": 240.0,
        "start_sec": 0.0,
        "end_sec": 51.96,
        "duration_sec": 51.96,
        "status": "published",
        "sentences": [
            make_locked_sentence(
                "s1",
                "Aku mau makan makanan semacam ini.",
                [
                    (0.00, 0.55, [
                        tok("感じ", "感じ", "かんじ", "kanji", "noun", "semacam ini", "nuansa; semacam"),
                        tok("の", "の", None, "no", "particle", "yang", "partikel penghubung"),
                    ]),
                    (0.85, 2.35, [
                        tok("ご飯", "ご飯", "ごはん", "gohan", "noun", "makanan / nasi", "nasi; makanan"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("食べたい", "食べる", "たべたい", "tabetai", "verb", "ingin makan", "ingin makan (食べる)"),
                        tok("と思います", "と思う", "とおもいます", "to omoimasu", "verb", "berencana", "saya mau/berencana"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s2",
                "Hari ini aku mau makan nasi wijen ini, sup miso, dan natto.",
                [
                    (3.05, 3.65, [
                        tok("今日", "今日", "きょう", "kyō", "noun", "hari ini", "hari ini"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                    ]),
                    (3.90, 4.30, [
                        tok("この", "この", None, "kono", "adj", "ini", "ini"),
                        punct("、"),
                    ]),
                    (5.00, 6.45, [
                        tok("ゴマ", "ゴマ", None, "goma", "noun", "wijen", "biji wijen"),
                        tok("の", "の", None, "no", "particle", "dengan", "partikel penghubung"),
                        tok("ご飯", "ご飯", "ごはん", "gohan", "noun", "nasi", "nasi"),
                        tok("と", "と", None, "to", "particle", "dan", "dan"),
                        punct("、"),
                    ]),
                    (7.55, 8.95, [
                        tok("お味噌汁", "味噌汁", "おみそしる", "omiso-shiru", "noun", "sup miso", "sup miso"),
                        tok("と", "と", None, "to", "particle", "dan", "dan"),
                        punct("、"),
                    ]),
                    (9.05, 10.50, [
                        tok("納豆", "納豆", "なっとう", "nattō", "noun", "natto", "natto"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("食べたい", "食べる", "たべたい", "tabetai", "verb", "ingin makan", "ingin makan (食べる)"),
                        tok("と思います", "と思う", "とおもいます", "to omoimasu", "verb", "berencana", "saya berencana"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s3",
                "Karena setelah ini langsung ada kelas, aku mau makan agak cepat.",
                [
                    (10.65, 12.45, [
                        tok("この後", "この後", "このあと", "kono ato", "noun", "setelah ini", "sesudah ini"),
                        tok("すぐに", "すぐに", None, "sugu ni", "adverb", "langsung", "segera; langsung"),
                        tok("レッスン", "レッスン", None, "ressun", "noun", "kelas", "kelas; pelajaran"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                        tok("ある", "ある", None, "aru", "verb", "ada", "ada"),
                        tok("ので", "ので", None, "node", "particle", "karena", "karena"),
                        punct("、"),
                    ]),
                    (12.65, 14.85, [
                        tok("ちょっと", "ちょっと", None, "chotto", "adverb", "agak", "sedikit; agak"),
                        tok("急いで", "急ぐ", "いそいで", "isoide", "verb", "buru-buru", "tergesa-gesa (急ぐ)"),
                        tok("食べていきたい", "食べる", "たべていきたい", "tabete ikitai", "verb", "ingin makan", "ingin makan"),
                        tok("と思います", "と思う", "とおもいます", "to omoimasu", "verb", "berencana", "saya berencana"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s4",
                "Wah, syukurlah! Terima kasih banyak. Tidak susah kan?",
                [
                    (21.20, 23.00, [
                        tok("あー", "あー", None, "ā", "interjection", "wah / oh", "seruan lega"),
                        punct("、"),
                        tok("良かった", "良い", "よかった", "yokatta", "adj", "syukurlah", "baguslah; syukurlah (良い)"),
                        tok("です", "だ", None, "desu", "aux", "sopan", "kopula sopan"),
                        punct("。"),
                    ]),
                    (23.10, 24.45, [
                        tok("ありがとうございます", "ありがとう", None, "arigatō gozaimasu", "interjection", "terima kasih", "terima kasih banyak"),
                        punct("。"),
                    ]),
                    (24.90, 26.35, [
                        tok("難しくなかった", "難しい", "むずかしくなかった", "muzukashikunakatta", "adj", "tidak susah?", "tidak sulit (lampau negatif 難しい)"),
                        punct("？"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s5",
                "Sekarang aku mau pergi ganti nail art.",
                [
                    (27.20, 30.45, [
                        tok("今から", "今から", "いまから", "ima kara", "adverb", "mulai sekarang", "mulai sekarang"),
                        tok("ネイル", "ネイル", None, "neiru", "noun", "nail art", "perawatan kuku"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("変え", "変える", "かえ", "kae", "verb", "mengganti", "mengganti (変える)"),
                        tok("に", "に", None, "ni", "particle", "untuk", "untuk"),
                        tok("行ってきたい", "行ってくる", "いってきたい", "itte kitai", "verb", "ingin pergi", "ingin pergi sebentar (行ってくる)"),
                        tok("と思います", "と思う", "とおもいます", "to omoimasu", "verb", "berencana", "saya berniat"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s6",
                "Kukuku sekarang seperti ini.",
                [
                    (31.65, 33.40, [
                        tok("今", "今", "いま", "ima", "noun", "sekarang", "sekarang"),
                        tok("の", "の", None, "no", "particle", "saat ini", "partikel penghubung"),
                        tok("ネイル", "ネイル", None, "neiru", "noun", "nail art", "nail art"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("こんな", "こんな", None, "konna", "adj", "seperti ini", "seperti ini"),
                        tok("感じ", "感じ", "かんじ", "kanji", "noun", "tampilannya", "tampilan; kesan"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s7",
                "Kukuku sudah tumbuh panjang banget sampai tidak bisa berbuat apa-apa.",
                [
                    (34.25, 36.70, [
                        tok("もう", "もう", None, "mō", "adverb", "sudah", "sudah"),
                        tok("爪", "爪", "つめ", "tsume", "noun", "kuku", "kuku jari"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                        tok("こんな", "こんな", None, "konna", "adj", "seperti ini", "begini"),
                        tok("感じ", "感じ", "かんじ", "kanji", "noun", "kondisi", "kondisi"),
                        tok("で", "で", None, "de", "particle", "dengan", "dengan"),
                        tok("めっちゃ", "めっちゃ", None, "metcha", "adverb", "banget", "sangat"),
                        tok("伸びてしまって", "伸びる", "のびてしまって", "nobite shimatte", "verb", "terlanjur panjang", "tumbuh panjang (伸びる)"),
                        punct("、"),
                    ]),
                    (37.00, 39.45, [
                        tok("すごい", "すごい", None, "sugoi", "adverb", "sangat", "sangat"),
                        tok("長くて", "長い", "ながくて", "nagakute", "adj", "panjang", "panjang (長い)"),
                        tok("何も", "何も", "なにも", "nani mo", "adverb", "apa pun tak", "tidak ada apa pun"),
                        tok("できない", "できる", None, "dekinai", "verb", "tidak bisa", "tidak dapat melakukan"),
                        tok("ので", "ので", None, "node", "particle", "karena", "karena"),
                        punct("、"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s8",
                "Aku mau ganti desain kuku baru sekaligus minta dipendekkan.",
                [
                    (39.75, 41.75, [
                        tok("新しく", "新しい", "あたらしく", "atarashiku", "adverb", "secara baru", "baru (新しい)"),
                        tok("ネイル", "ネイル", None, "neiru", "noun", "nail art", "nail art"),
                        tok("の", "の", None, "no", "particle", "dari", "partikel penghubung"),
                        tok("デザイン", "デザイン", None, "dezain", "noun", "desain", "desain; motif"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("変える", "変える", "かえる", "kaeru", "verb", "mengganti", "mengganti"),
                        tok("の", "の", None, "no", "particle", "hal", "nominalizer"),
                        tok("と", "と", None, "to", "particle", "dan", "dan"),
                        punct("、"),
                    ]),
                    (41.90, 45.15, [
                        tok("短く", "短い", "みじかく", "mijikaku", "adverb", "pendek", "pendek (短い)"),
                        tok("してもらい", "してもらう", None, "shite morai", "verb", "minta dibuatkan", "minta dilakukan orang lain"),
                        tok("に", "に", None, "ni", "particle", "untuk", "untuk"),
                        tok("行ってきたい", "行ってくる", "いってきたい", "itte kitai", "verb", "ingin pergi", "ingin pergi sebentar"),
                        tok("と思います", "と思う", "とおもいます", "to omoimasu", "verb", "berencana", "saya berniat"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s9",
                "Baju hari ini seperti ini. Kalau begitu aku berangkat ya!",
                [
                    (47.30, 48.95, [
                        tok("今日", "今日", "きょう", "kyō", "noun", "hari ini", "hari ini"),
                        tok("の", "の", None, "no", "particle", "untuk", "partikel penghubung"),
                        tok("服", "服", "ふく", "fuku", "noun", "pakaian", "baju; pakaian"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("こんな", "こんな", None, "konna", "adj", "seperti ini", "seperti ini"),
                        tok("感じ", "感じ", "かんじ", "kanji", "noun", "tampilannya", "gaya; tampilan"),
                        tok("です", "だ", None, "desu", "aux", "adalah", "kopula sopan"),
                        punct("。"),
                    ]),
                    (49.10, 50.85, [
                        tok("じゃあ", "じゃあ", None, "jā", "conj", "kalau begitu", "nah; kalau begitu"),
                        tok("行ってきます", "行ってくる", "いってきます", "itte kimasu", "interjection", "aku berangkat", "salam pamit keluar rumah"),
                        punct("。"),
                    ]),
                ],
            ),
        ],
    },
    # ==================== CLIP 5: clip_cc_kumi_podcast_05.mp4 ====================
    {
        "clip_id": "clip_cc_kumi_podcast_05",
        "youtube_video_id": "we6eAG5TfBw",
        "youtube_url": "https://www.youtube.com/watch?v=we6eAG5TfBw",
        "video_url": "./videos/clip_cc_kumi_podcast_05.mp4",
        "license": "CC BY 3.0",
        "license_url": "https://creativecommons.org/licenses/by/3.0/",
        "channel_name": "peko peko vlog",
        "channel_avatar_url": KUMI_AVATAR,
        "title": "Belajar 'Bahasa Jepang yang Hidup' dengan Kecepatan Asli",
        "level": "N4-N3",
        "source_start_sec": 15.0,
        "source_end_sec": 55.88,
        "start_sec": 0.0,
        "end_sec": 40.88,
        "duration_sec": 40.88,
        "status": "published",
        "sentences": [
            make_locked_sentence(
                "s1",
                "Terima kasih sudah datang menonton video kali ini juga.",
                [
                    (0.05, 1.00, [
                        tok("今回", "今回", "こんかい", "konkai", "noun", "kali ini", "kali ini"),
                        tok("の", "の", None, "no", "particle", "dari", "partikel penghubung"),
                        tok("動画", "動画", "どうが", "dōga", "noun", "video", "video"),
                        tok("も", "も", None, "mo", "particle", "juga", "juga"),
                    ]),
                    (1.30, 2.40, [
                        tok("見に来てくれて", "見に来る", "みにきてくれて", "mi ni kite kurete", "verb", "datang menonton", "berkenan datang menonton"),
                    ]),
                    (2.55, 3.80, [
                        tok("ありがとうございます", "ありがとう", None, "arigatō gozaimasu", "interjection", "terima kasih", "terima kasih banyak"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s2",
                "Kali ini berbeda dari format vlog, aku mau mencoba buat podcast. Yeay!",
                [
                    (4.30, 5.85, [
                        tok("今回", "今回", "こんかい", "konkai", "noun", "kali ini", "kali ini"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("vlog", "vlog", None, "buirogu", "noun", "vlog", "video blog"),
                        tok("形式", "形式", "けいしき", "keishiki", "noun", "format", "bentuk; format"),
                        tok("と", "と", None, "to", "particle", "dengan", "dengan"),
                        tok("違って", "違う", "ちがって", "chigatte", "verb", "berbeda", "berbeda (違う)"),
                    ]),
                    (6.05, 8.10, [
                        tok("ポッドキャスト", "ポッドキャスト", None, "poddokyasuto", "noun", "podcast", "siaran podcast"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("してみたい", "してみる", None, "shite mitai", "verb", "ingin coba", "ingin mencoba"),
                        tok("と思います", "と思う", "とおもいます", "to omoimasu", "verb", "berencana", "saya berniat"),
                        punct("。"),
                    ]),
                    (8.30, 9.25, [
                        tok("イエーイ", "イエーイ", None, "iēi", "interjection", "yeay!", "sorakan gembira (yeay!)"),
                        punct("！"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s3",
                "Ya, terima kasih banyak sudah datang menonton.",
                [
                    (9.35, 10.20, [
                        tok("はい", "はい", None, "hai", "interjection", "ya", "ya"),
                        punct("、"),
                    ]),
                    (11.10, 13.60, [
                        tok("見に来てくれて", "見に来る", "みにきてくれて", "mi ni kite kurete", "verb", "datang menonton", "berkenan datang menonton"),
                        tok("本当に", "本当", "ほんとうに", "hontō ni", "adverb", "sungguh", "sungguh; benar-benar"),
                        tok("ありがとうございます", "ありがとう", None, "arigatō gozaimasu", "interjection", "terima kasih", "terima kasih banyak"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s4",
                "Kalian yang menonton channel ini tertarik dengan budaya Jepang,",
                [
                    (14.45, 16.45, [
                        tok("あの", "あの", None, "ano", "interjection", "emm", "kata pengantar"),
                        punct("、"),
                        tok("この", "この", None, "kono", "adj", "ini", "ini"),
                        tok("チャンネル", "チャンネル", None, "channeru", "noun", "channel", "kanal YouTube"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("見てくれてる", "見る", "みてくれてる", "mite kureteru", "verb", "yang menonton", "yang berkenan menonton"),
                        tok("皆さん", "皆さん", "みなさん", "minasan", "noun", "kalian semua", "semuanya"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        punct("、"),
                    ]),
                    (16.60, 18.95, [
                        tok("日本", "日本", "にほん", "Nihon", "noun", "Jepang", "Jepang"),
                        tok("の", "の", None, "no", "particle", "dari", "partikel penghubung"),
                        tok("文化", "文化", "ぶんか", "bunka", "noun", "budaya", "kebudayaan"),
                        tok("について", "について", None, "ni tsuite", "particle", "tentang", "mengenai; tentang"),
                        tok("興味", "興味", "きょうみ", "kyōmi", "noun", "minat", "ketertarikan; minat"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                        tok("あったりとか", "ある", None, "attari toka", "verb", "punya seperti", "memiliki hal seperti"),
                        punct("、"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s5",
                "Dan kurasa banyak pelajar yang belajar Bahasa Jepang ya,",
                [
                    (19.15, 21.45, [
                        tok("日本語", "日本語", "にほんご", "Nihongo", "noun", "Bahasa Jepang", "Bahasa Jepang"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("勉強してくれてる", "勉強する", "べんきょうしてくれてる", "benkyō shite kureteru", "verb", "sedang belajar", "berkenan belajar"),
                    ]),
                    (22.00, 23.90, [
                        tok("学生さん", "学生", "がくせいさん", "gakusei-san", "noun", "pelajar", "pelajar; murid"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                        tok("多い", "多い", "おおい", "ōi", "adj", "banyak", "banyak"),
                        tok("と思う", "と思う", "とおもう", "to omou", "verb", "menurutku", "saya rasa"),
                        tok("んですけど", "んですけど", None, "n desu kedo", "aux", "sih", "penghubung"),
                        punct("、"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s6",
                "Demi para pelajar seperti kalian, aku mau menyampaikan 'Bahasa Jepang yang hidup'.",
                [
                    (24.45, 26.15, [
                        tok("そういう", "そういう", None, "sō iu", "adj", "seperti itu", "yang seperti itu"),
                        tok("学生さんたち", "学生", "がくせいさんたち", "gakusei-santachi", "noun", "para pelajar", "para murid"),
                        tok("のため", "ため", None, "no tame", "noun", "demi", "untuk; demi"),
                        tok("に", "に", None, "ni", "particle", "untuk", "untuk"),
                    ]),
                    (27.05, 29.30, [
                        punct("「"),
                        tok("生きた", "生きる", "いきた", "ikita", "verb", "yang hidup", "hidup; autentik (生きる)"),
                        tok("日本語", "日本語", "にほんご", "Nihongo", "noun", "Bahasa Jepang", "Bahasa Jepang"),
                        punct("」"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("お届けしたい", "届ける", "おとどけしたい", "otodoke shitai", "verb", "ingin sampaikan", "ingin menyampaikan (届ける)"),
                        tok("と思ってます", "と思う", "とおもってます", "to omottemasu", "verb", "berniat", "sedang berniat"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s7",
                "Jadi di channel ini aku tidak akan berbicara pelan-pelan.",
                [
                    (29.90, 32.30, [
                        tok("なので", "なので", None, "nanode", "conj", "karena itu", "jadi; oleh karena itu"),
                        punct("、"),
                        tok("私", "私", "わたし", "watashi", "noun", "aku", "saya; aku"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("この", "この", None, "kono", "adj", "ini", "ini"),
                        tok("チャンネル", "チャンネル", None, "channeru", "noun", "channel", "kanal"),
                        tok("で", "で", None, "de", "particle", "di", "di"),
                    ]),
                    (32.70, 34.40, [
                        tok("ゆっくり", "ゆっくり", None, "yukkuri", "adverb", "pelan-pelan", "perlahan-lahan"),
                        tok("話す", "話す", "はなす", "hanasu", "verb", "berbicara", "berbicara"),
                        tok("こと", "こと", None, "koto", "noun", "hal", "hal"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("ありません", "ある", None, "arimasen", "verb", "tidak ada", "tidak ada"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s8",
                "Aku mau bagikan Bahasa Jepang alami seperti caraku bicara sehari-hari.",
                [
                    (34.90, 38.45, [
                        tok("私", "私", "わたし", "watashi", "noun", "aku", "saya; aku"),
                        tok("の", "の", None, "no", "particle", "milik", "partikel subjek klausa"),
                        tok("いつも", "いつも", None, "itsumo", "adverb", "selalu", "selalu; biasanya"),
                        tok("話す", "話す", "はなす", "hanasu", "verb", "berbicara", "berbicara"),
                        tok("ような", "ようだ", None, "yō na", "aux", "seperti", "seperti; bagaikan"),
                        tok("自然な", "自然だ", "しぜんな", "shizen na", "adj", "alami", "natural; alami"),
                        tok("日本語", "日本語", "にほんご", "Nihongo", "noun", "Bahasa Jepang", "Bahasa Jepang"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("みんな", "みんな", None, "minna", "noun", "semuanya", "semua orang"),
                        tok("に", "に", None, "ni", "particle", "kepada", "kepada"),
                        tok("お届けしたい", "届ける", "おとどけしたい", "otodoke shitai", "verb", "ingin bagikan", "ingin menyampaikan"),
                        tok("と", "と", None, "to", "particle", "bahwa", "partikel kutipan"),
                    ]),
                    (38.75, 39.75, [
                        tok("思っています", "思う", "おもっています", "omotte imasu", "verb", "berniat", "sedang berniat (思う)"),
                        punct("。"),
                    ]),
                    (40.40, 40.80, [
                        tok("で", "で", None, "de", "conj", "lalu", "lalu"),
                        punct("、"),
                    ]),
                ],
            ),
        ],
    },
    # ==================== CLIP 6: clip_cc_sakura_sendai_06.mp4 ====================
    {
        "clip_id": "clip_cc_sakura_sendai_06",
        "youtube_video_id": "iZ-iJos-R_c",
        "youtube_url": "https://www.youtube.com/watch?v=iZ-iJos-R_c",
        "video_url": "./videos/clip_cc_sakura_sendai_06.mp4",
        "license": "CC BY 3.0",
        "license_url": "https://creativecommons.org/licenses/by/3.0/",
        "channel_name": "SAKURA TIPS",
        "channel_avatar_url": SAKURA_AVATAR,
        "title": "Menjelajahi Kota Baru yang Ramai dan Nyaman",
        "level": "N4",
        "source_start_sec": 94.14,
        "source_end_sec": 146.11,
        "start_sec": 0.0,
        "end_sec": 51.97,
        "duration_sec": 51.97,
        "status": "published",
        "sentences": [
            make_locked_sentence(
                "s1",
                "Aku pikir ini kota yang ramai ya.",
                [
                    (0.25, 0.90, [
                        tok("にぎやかな", "にぎやかだ", None, "nigiyaka na", "adj", "ramai", "ramai; hidup; meriah"),
                    ]),
                    (1.25, 2.35, [
                        tok("街", "街", "まち", "machi", "noun", "kota", "kota; kawasan"),
                        tok("だな", "だな", None, "da na", "aux", "ya ternyata", "ekspresi kesan"),
                        tok("と", "と", None, "to", "particle", "bahwa", "partikel kutipan"),
                    ]),
                    (2.40, 3.50, [
                        tok("思いました", "思う", "おもいました", "omoimashita", "verb", "aku pikir", "merasa; berpikir (思う)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s2",
                "Dan bersamaan dengan itu, kurasa kota ini tampak nyaman ditinggali.",
                [
                    (6.25, 6.80, [
                        tok("そして", "そして", None, "soshite", "conj", "dan lalu", "kemudian; dan"),
                        punct("、"),
                    ]),
                    (7.80, 8.85, [
                        tok("それと同時に", "同時", "それとどうじに", "sore to dōji ni", "adverb", "bersamaan itu", "pada saat yang sama"),
                    ]),
                    (9.45, 11.45, [
                        tok("住みやすそうな", "住みやすい", "すみやすそうな", "sumiyasusō na", "adj", "tampak nyaman", "terlihat nyaman ditinggali"),
                        tok("街", "街", "まち", "machi", "noun", "kota", "kota"),
                        tok("だな", "だな", None, "da na", "aux", "ya", "ekspresi kesan"),
                        tok("とも", "とも", None, "to mo", "particle", "juga", "juga (kutipan)"),
                    ]),
                    (11.60, 12.40, [
                        tok("思いました", "思う", "おもいました", "omoimashita", "verb", "aku pikir", "berpikir (思う)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s3",
                "Biasanya aku tinggal di Tokyo, tapi...",
                [
                    (14.85, 17.40, [
                        tok("私", "私", "わたし", "watashi", "noun", "saya", "saya; aku"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("普段", "普段", "ふだん", "fudan", "adverb", "biasanya", "sehari-hari; biasanya"),
                        tok("東京", "東京", "とうきょう", "Tōkyō", "noun", "Tokyo", "kota Tokyo"),
                        tok("に", "に", None, "ni", "particle", "di", "lokasi tinggal"),
                        tok("住んでいる", "住む", "すんでいる", "sunde iru", "verb", "tinggal", "bertempat tinggal (住む)"),
                    ]),
                    (17.75, 18.50, [
                        tok("のですが", "のですが", None, "no desu ga", "aux", "memang tapi", "penghubung sopan"),
                        punct("、"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s4",
                "Aku jarang terpikir untuk berwisata keliling Tokyo.",
                [
                    (19.25, 19.90, [
                        tok("あまり", "あまり", None, "amari", "adverb", "jarang", "jarang; tidak terlalu"),
                    ]),
                    (20.50, 22.95, [
                        tok("東京観光", "東京観光", "とうきょうかんこう", "Tōkyō kankō", "noun", "wisata Tokyo", "wisata keliling Tokyo"),
                        tok("を", "を", None, "o", "particle", "objek", "partikel objek"),
                        tok("しよう", "する", None, "shiyō", "verb", "mau melakukan", "berniat melakukan"),
                    ]),
                    (23.55, 24.30, [
                        tok("という", "という", None, "to iu", "particle", "yang berupa", "yang disebut; berupa"),
                    ]),
                    (25.45, 27.00, [
                        tok("気持ち", "気持ち", "きもち", "kimochi", "noun", "niat / perasaan", "perasaan; niat"),
                        tok("には", "には", None, "ni wa", "particle", "menjadi", "partikel"),
                        tok("なりません", "なる", None, "narimasen", "verb", "tidak muncul", "tidak menjadi (なる)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s5",
                "Jadi paling sering di rumah atau jalan di sekitar lingkungan saja,",
                [
                    (28.50, 29.10, [
                        tok("なので", "なので", None, "nanode", "conj", "karena itu", "jadi; oleh karena itu"),
                        punct("、"),
                    ]),
                    (29.95, 31.70, [
                        tok("結構", "結構", "けっこう", "kekkō", "adverb", "lumayan", "cukup; lumayan"),
                        tok("家", "家", "いえ", "ie", "noun", "rumah", "rumah"),
                        tok("とか", "とか", None, "toka", "particle", "seperti", "seperti; atau"),
                        punct("、"),
                    ]),
                    (31.90, 32.50, [
                        tok("あとは", "あと", None, "ato wa", "conj", "atau selebihnya", "selain itu; sisanya"),
                    ]),
                    (32.65, 35.15, [
                        tok("近所", "近所", "きんじょ", "kinjo", "noun", "sekitar rumah", "sekitar rumah; tetangga"),
                        tok("を", "を", None, "o", "particle", "melalui", "lintasan berjalan"),
                        tok("歩く", "歩く", "あるく", "aruku", "verb", "berjalan", "berjalan kaki"),
                        tok("ぐらい", "ぐらい", None, "gurai", "particle", "sebatas", "hanya sebatas"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                    ]),
                    (35.50, 36.80, [
                        tok("多い", "多い", "おおい", "ōi", "adj", "sering", "banyak; sering"),
                        tok("のですが", "のですが", None, "no desu ga", "aux", "tapi", "penghubung kontras"),
                        punct("、"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s6",
                "Sekarang karena datang ke kota baru seperti ini,",
                [
                    (37.70, 39.15, [
                        tok("ま", "まあ", None, "ma", "interjection", "yah", "kata pengisi ringan"),
                        punct("、"),
                        tok("今", "今", "いま", "ima", "noun", "sekarang", "sekarang"),
                        tok("は", "は", None, "wa", "particle", "topik", "partikel topik"),
                        tok("こうやって", "こうやって", None, "kō yatte", "adverb", "seperti ini", "dengan cara begini"),
                    ]),
                    (39.55, 41.80, [
                        tok("新しい", "新しい", "あたらしい", "atarashii", "adj", "baru", "baru"),
                        tok("街", "街", "まち", "machi", "noun", "kota", "kota"),
                        tok("に", "に", None, "ni", "particle", "ke", "ke"),
                        tok("来ている", "来る", "きている", "kite iru", "verb", "sedang datang", "sedang berada/datang (来る)"),
                        tok("ので", "ので", None, "node", "particle", "karena", "karena"),
                        punct("、"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s7",
                "Aku berjalan-jalan ke berbagai tempat sambil penasaran ada apa saja.",
                [
                    (42.90, 44.60, [
                        tok("ま", "まあ", None, "ma", "interjection", "yah", "kata pengisi ringan"),
                        punct("、"),
                        tok("どんな", "どんな", None, "donna", "adj", "seperti apa", "macam apa"),
                        tok("もの", "もの", None, "mono", "noun", "hal / benda", "barang; hal"),
                        tok("が", "が", None, "ga", "particle", "subjek", "partikel subjek"),
                        tok("ある", "ある", None, "aru", "verb", "ada", "ada"),
                        tok("のかな", "のかな", None, "no kana", "particle", "ya kira-kira", "bertanya-tanya lembut"),
                        tok("と思って", "と思う", "とおもって", "to omotte", "verb", "sambil pikir", "berpikir demikian"),
                    ]),
                    (45.15, 46.15, [
                        tok("色々", "色々", "いろいろ", "iroiro", "adverb", "berbagai macam", "bermacam-macam"),
                        tok("歩いています", "歩く", "あるいています", "aruite imasu", "verb", "sedang jalan", "sedang berjalan-jalan (歩く)"),
                        punct("。"),
                    ]),
                ],
            ),
            make_locked_sentence(
                "s8",
                "Kalau datang ke kota baru...",
                [
                    (48.70, 50.45, [
                        tok("新しい", "新しい", "あたらしい", "atarashii", "adj", "baru", "baru"),
                        tok("街", "街", "まち", "machi", "noun", "kota", "kota"),
                        tok("に", "に", None, "ni", "particle", "ke", "ke"),
                        tok("来ると", "来る", "くると", "kuru to", "verb", "kalau datang", "jika/ketika datang (来る)"),
                        punct("、"),
                    ]),
                ],
            ),
        ],
    },
]


def main() -> int:
    out_path = Path("/home/biladynabhan6/.gemini/antigravity/scratch/gravity-shorts-pwa/data/clips.json")
    payload = {"version": "2.2", "language_pair": "ja-id", "clips": CURATED_CLIPS}
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {len(CURATED_CLIPS)} acoustically phrase-locked clips to {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
