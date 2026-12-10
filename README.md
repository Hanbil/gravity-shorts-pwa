# Gravity Shorts PWA — Kurasi Klip YouTube Bahasa Jepang (30–60 Detik)

Koleksi klip video pendek belajar Bahasa Jepang (dengan terjemahan & glosa Bahasa Indonesia + Furigana) yang dipotong secara virtual sesuai spesifikasi PRD menggunakan timestamp YouTube (`start_sec` – `end_sec`).

## Struktur Folder

- `data/clips.json` — Dataset utama siap pakai sesuai skema JSON PRD (`6` klip terkurasi dengan tokenisasi kata, *furigana*, *romaji*, jenis kata/POS, *lemma*, *word-level timestamp*, glosa karaoke, dan terjemahan Bahasa Indonesia).
- `data/raw_clips.json` — Hasil ekstraksi mentah dari 6 video (18 kandidat klip) sebelum proses kurasi & pengayaan Bahasa Indonesia.
- `scripts/clip_youtube.py` — Skrip Python untuk mencari video dari channel YouTube, memverifikasi izin *embed*, mengambil transkrip Bahasa Jepang asli, dan memotongnya menjadi kandidat klip 30–60 detik di batas kalimat.
- `scripts/build_curated_clips.py` — Pembangun `data/clips.json` dengan alokasi *word-level timestamp* proporsional.
- `scripts/validate_clips.py` — Validator ketat untuk memastikan durasi 30–60 detik, kecocokan token vs kalimat, kelengkapan *furigana* hiragana pada kanji, dan urutan timestamp.

## Daftar Klip Terkurasi (`data/clips.json`)

| ID Klip | Channel | Judul Klip | Level | Durasi | Link Langsung ke Timestamp |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `clip_shun_okinawa_01` | Japanese with Shun | Road Trip di Okinawa Bareng Teman | N5-N4 | 51.76s | https://youtu.be/9p2cwooJKXQ?t=69 |
| `clip_shun_breakfast_02` | Japanese with Shun | Sarapan di Hotel (Kosakata Makanan N5) | N5 | 47.50s | https://youtu.be/KDERBlca1kk?t=55 |
| `clip_bitesize_honne_03` | Bite Size Japanese | Kenapa Orang Jepang Jarang Mengungkapkan Isi Hati? | N3 | 51.04s | https://youtu.be/BuUoRUQZn2g?t=19 |
| `clip_bitesize_december_04` | Bite Size Japanese | Suasana Bulan Desember & Musim Dingin di Jepang | N3 | 46.35s | https://youtu.be/qybUttdE1qo?t=16 |
| `clip_akane_sns_05` | あかね的日本語教室 | Kebiasaan Tanpa Sadar Membuka Instagram | N4-N3 | 42.62s | https://youtu.be/IkLJGoOboeQ?t=165 |
| `clip_akane_park_06` | あかね的日本語教室 | Jalan-Jalan di Taman Tepi Teluk Tokyo | N4 | 44.91s | https://youtu.be/JUUGVpSa_hU?t=18 |

## Cara Menjalankan Skrip

Mencari & memotong video baru dari channel YouTube atau URL video tertentu:

```bash
python3 scripts/clip_youtube.py \
  --channels @JapanesewithShun @the_bitesize_japanese_podcast @Akane-JapaneseClass \
  --max-per-channel 2 \
  --out data/raw_clips.json
```

Atau dari link video spesifik:

```bash
python3 scripts/clip_youtube.py --videos "https://www.youtube.com/watch?v=VIDEO_ID" --out data/raw_clips.json
```

Memvalidasi `data/clips.json`:

```bash
python3 scripts/validate_clips.py data/clips.json
```
