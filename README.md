# KlipJepang — Short-Video Belajar Bahasa Jepang (100% Bebas Iklan • PWA)

Mobile-First Web App (PWA) untuk belajar Bahasa Jepang natural lewat feed *short video scrolling* **1-swipe tanpa batas (random infinite scroll) ala TikTok** dengan tampilan *split-screen* ala **Gravity (`Moments`)** — **0% iklan YouTube, 100% gratis, dan legal (Creative Commons CC BY 3.0)**.

## Link Live (GitHub Pages + Internet Archive CDN)

- **Aplikasi Utama (Feed Short Video):** https://hanbil.github.io/gravity-shorts-pwa/
- **Admin Review Studio (FR-04):** https://hanbil.github.io/gravity-shorts-pwa/admin.html
- **Repository GitHub:** https://github.com/Hanbil/gravity-shorts-pwa
- **Arsip Video CC-BY Vol. 1 (Internet Archive):** https://archive.org/details/klipjepang-cc-japanese-001
- **Arsip Video CC-BY Vol. 2 (Internet Archive):** https://archive.org/details/klipjepang-cc-japanese-002
- **Arsip Video CC-BY Vol. 3 (Internet Archive):** https://archive.org/details/klipjepang-cc-japanese-003
- **Arsip Video CC-BY Vol. 4 (Internet Archive):** https://archive.org/details/klipjepang-cc-japanese-004
- **Arsip Video CC-BY Vol. 5 (Internet Archive):** https://archive.org/details/klipjepang-cc-japanese-005

## Versi v5.1 (1,046 Klip Aktif — Channel-Diverse & Video-Diverse Random Scroll)

- **Acak Channel & Acak Video Sejati (`js/clip-bag.js`):** 21 chunk di-shard ulang per grup channel dengan stratifikasi sumber video YouTube (setiap chunk `peko peko vlog` memuat 18–24 video berbeda, bukan hanya 2–3 video). Boot paralel memuat semua 4 grup channel sekaligus sehingga 8 channel langsung tersedia sejak swipe pertama, **0% channel beruntun sama**, **0% video sumber beruntun sama**, dan channel + klip pertama selalu berbeda setiap kali aplikasi dibuka ulang.
- **Total Konten:** **1,046 klip video MP4 bebas iklan (`CC BY 3.0`)** • **12,135 kalimat** • **129,492 kosakata** (furigana hiragana di atas Kanji, romaji, jenis kata, lemma, glos karaoke Bahasa Indonesia real-time, & kamus tap instan).
- **Distribusi Hosting:** 56 klip di GitHub Pages + **990 klip** di Internet Archive CDN (`HTTP 206 Partial Content`, `Accept-Ranges: bytes`).
- **Channel CC BY 3.0:** peko peko vlog: 823, GOLDNRUSH PODCAST: 150, Unplugged podcast: 51, Advanced Japanese Academy: 6, SAKURA TIPS: 5, GOLEARN: 4, Micaela ミカエラ: 4, Odile오딜: 3.
- **Sebaran Level JLPT:** N4-N3: 576, N4: 289, N3: 163, N5-N4: 14, N5: 4.
