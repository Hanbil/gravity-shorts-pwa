# KlipJepang — Short-Video Belajar Bahasa Jepang (Gravity Moments PWA)

Mobile-First Web App (PWA) untuk belajar Bahasa Jepang natural lewat feed *short video scrolling* ala TikTok dengan tampilan *split-screen* ala **Gravity (`Moments`)**.

## Link Live (GitHub Pages — Siap Diakses dari HP Mana Pun)

- **Aplikasi Utama (Feed Short Video):** https://hanbil.github.io/gravity-shorts-pwa/
- **Admin Review Studio (FR-04):** https://hanbil.github.io/gravity-shorts-pwa/admin.html
- **Repository GitHub:** https://github.com/Hanbil/gravity-shorts-pwa

## Fitur Utama (MVP v1.0)

- **Split-Screen Gravity Moments Layout (`100dvh`):** Video YouTube 16:9 di atas (potongan virtual 30–60 detik via YouTube IFrame API) + kartu transkrip interaktif *auto-scroll* di bawah + *action rail* vertikal ala TikTok di sisi kanan.
- **Furigana & Real-Time Karaoke Gloss:** Menampilkan `<ruby>` furigana pada kanji, warna highlight berdasarkan jenis kata (*Part of Speech*), serta glosa Bahasa Indonesia yang muncul *real-time* tepat di bawah kata yang sedang diucapkan.
- **Kamus Instan (*Tap-to-Lookup Popover*):** Ketuk kata Jepang mana saja untuk *auto-pause* video dan melihat furigana, romaji, jenis kata, bentuk dasar (*lemma*), audio pelafalan Jepang (`ja-JP`), dan arti Bahasa Indonesia lengkap.
- **PWA Installable:** Bisa dipasang ke *Home Screen* Android Chrome maupun iOS Safari.
- **Admin Clipper Pipeline (`scripts/clip_youtube.py` + `admin.html`):** Cari video YouTube Bahasa Jepang, cek izin *embed*, ambil transkrip, potong menjadi segmen 30–60 detik di batas kalimat, lalu *review* & ekspor `data/clips.json`.

## Daftar Klip Terkurasi (`data/clips.json`)

| ID Klip | Channel | Judul Klip | Level | Durasi | Link Timestamp YouTube |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `clip_shun_okinawa_01` | Japanese with Shun | Road Trip di Okinawa Bareng Teman | N5-N4 | 51.76s | https://youtu.be/9p2cwooJKXQ?t=69 |
| `clip_shun_breakfast_02` | Japanese with Shun | Sarapan di Hotel (Kosakata Makanan N5) | N5 | 47.50s | https://youtu.be/KDERBlca1kk?t=55 |
| `clip_bitesize_honne_03` | Bite Size Japanese | Kenapa Orang Jepang Jarang Mengungkapkan Isi Hati? | N3 | 51.04s | https://youtu.be/BuUoRUQZn2g?t=19 |
| `clip_bitesize_december_04` | Bite Size Japanese | Suasana Bulan Desember & Musim Dingin di Jepang | N3 | 46.35s | https://youtu.be/qybUttdE1qo?t=16 |
| `clip_akane_sns_05` | あかね的日本語教室 | Kebiasaan Tanpa Sadar Membuka Instagram | N4-N3 | 42.62s | https://youtu.be/IkLJGoOboeQ?t=165 |
| `clip_akane_park_06` | あかね的日本語教室 | Jalan-Jalan di Taman Tepi Teluk Tokyo | N4 | 44.91s | https://youtu.be/JUUGVpSa_hU?t=18 |

## Menjalankan Lokal & Menambah Video Baru

```bash
# Preview lokal
python3 -m http.server 8000

# Mencari & memotong klip 30-60 detik dari channel/URL YouTube baru
python3 scripts/clip_youtube.py --videos "https://www.youtube.com/watch?v=VIDEO_ID" --out data/raw_clips.json

# Validasi dataset clips.json
python3 scripts/validate_clips.py data/clips.json
```
