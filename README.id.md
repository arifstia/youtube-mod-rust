<div align="center">

<img src="icon.png" alt="Ikon YouTube Mod Rust" width="128" height="128">

# YouTube Mod Rust

**YouTube TV tanpa iklan + SponsorBlock untuk Samsung Tizen TV — loader & user script pure-ES5, dikemas jadi widget `.wgt` (Tizen 5.0+).**

Dibuat oleh [arifstia](https://github.com/arifstia) · MIT © 2026

[![Release](https://img.shields.io/github/v/release/arifstia/youtube-mod-rust?style=for-the-badge&color=e11d48)](https://github.com/arifstia/youtube-mod-rust/releases/latest)
[![Lisensi](https://img.shields.io/github/license/arifstia/youtube-mod-rust?style=for-the-badge&color=2563eb)](LICENSE)
[![JavaScript ES5](https://img.shields.io/badge/JavaScript-ES5-f7df1e?style=for-the-badge&logo=javascript&logoColor=black)](loader.js)
[![Tizen tv-samsung](https://img.shields.io/badge/Tizen-tv--samsung-1428a0?style=for-the-badge)](config.xml)

[English](README.md) | [Bahasa Indonesia](README.id.md)

![Menu pengaturan YouTube Mod v2.5.1 — panel apung gelap semi-transparan di atas YouTube TV dengan enam tab ikon di bawah, sakelar aksen merah, dan kredit by:ar_sep · v2.5.1](settings-menu.png)

</div>

## ✨ Yang kamu dapat

- 🚫 **Tanpa iklan (No ads)** — dua lapis, keduanya di kode injeksi kita sendiri:
  - script injeksi mem-patch `JSON.parse` untuk membuang `adPlacements`,
    `adSlots`, `playerAds`, `adBreakHeartbeatParams` dan `paidContentOverlay`
    dari respons player;
  - TV user script memblokir request `fetch`/XHR ke host iklan yang dikenal
    (`doubleclick.net`, `googlesyndication.com`, `googleadservices.com`,
    `adservice.google.com`, `2mdn.net`).
- ⏭ **SponsorBlock** — mengambil segmen skip untuk video yang sedang diputar
  dari `sponsor.ajay.app` lalu melewatinya otomatis. Kategori aktif default:
  `sponsor`, `selfpromo`, `interaction`, `intro`, `outro`, `preview`,
  `music_offtopic` (`filler` mati). Toggle dengan tombol **Hijau**; override
  disimpan di `localStorage` (`ytmod_sb_enabled`, `ytmod_sb_categories`).
- ⚙️ **Menu pengaturan di TV (6 tab)** — tekan **Kuning** (atau tahan **Hijau**
  1 detik, atau buka **YouTube Mod** di menu Setelan YouTube) untuk membuka
  overlay sidebar transparan yang bisa dinavigasi remote (`Atas/Bawah` pilih,
  `Kanan/OK` buka/ubah, `Kiri/Kanan` sesuaikan nilai, `Kembali` balik):
  - **🛡 Pemblokiran** — status blokir iklan, toggle SponsorBlock, submenu per
    kategori, sembunyikan kartu belanja/produk, dan jumlah segmen aktif.
  - **▶ Pemutaran** — kunci kualitas video (`Auto` / `1080p` / `720p`), toggle
    subtitle, autoplay berikutnya, kecepatan putar (`0,75×`–`2×`), dan sleep
    timer (`15` / `30` / `60` / `90` menit).
  - **🎤 Karaoke** — tab khusus mode karaoke, sinkron lirik per video, muat
    ulang lirik, mode hapus vokal (`Seimbang` / `Agresif` / `Total`), kekuatan
    hapus vokal, mikrofon, dan volume mikrofon.
  - **🎨 Tampilan** — jam digital, kualitas thumbnail (`360p` / `720p` /
    `1080p`), transparansi menu (`Solid` default / `Glass` / `Gelap Pekat`), efek fade
    halus, bahasa menu (`Indonesia` / `English`), reset pengaturan, dan tutup.
  - **⚡ Shorts** — tampilkan/sembunyikan Shorts (aplikasi memuat ulang otomatis
    saat diubah), blokir iklan Shorts, tombol **Buka Shorts (Uji)**, dan
    diagnostik Shorts (nama/versi client, mode halaman, User-Agent).
  - **⚙️ Sistem** — cek rilis terbaru GitHub (menampilkan versi terpasang),
    mode hemat memori (pembersihan berkala node iklan tersembunyi & cache DOM),
    dan aksi **Bersihkan memori sekarang**.
- 🎤 **Mode karaoke** — lirik tersinkron dari [LRCLIB](https://lrclib.net) di
  atas video (baris aktif besar, baris berikutnya redup), dicocokkan dari judul
  dan durasi video, dengan offset sinkron per video (`-5,0 dtk` s.d. `+5,0 dtk`,
  langkah `0,5 dtk`). Pemuatan mencoba ulang otomatis dengan timeout, dan
  **Muat ulang lirik** mengambil ulang lirik video saat ini.
- 🎚️ **Hapus vokal & mikrofon** — filter Mid/Side Web Audio dengan tiga mode:
  **Seimbang** (`250 Hz – 4,2 kHz`), **Agresif** (`175 Hz – 5,8 kHz`, default),
  dan **Total** (L-R murni, hanya sub-bass di bawah `120 Hz` yang dipertahankan),
  memakai filter 24 dB/oct bertingkat, makeup gain, dan limiter. Termasuk
  monitoring mikrofon ke speaker TV dengan gain yang bisa diatur.
- 🖼️ **Thumbnail lebih tajam** — thumbnail `ytimg` kecil dari YouTube TV
  dinaikkan resolusinya (`360p` / `720p` / `1080p`, bisa dipilih), termasuk
  `srcset`, tile CSS background, elemen yang didaur ulang, dan thumbnail di
  dalam shadow DOM, dengan fallback otomatis kalau ukurannya tidak tersedia.
- 🧩 **TV user script sendiri** — tanpa CDN eksternal atau script pihak ketiga:
  semuanya ada di satu sumber `tv_user.js` dan di-inject dari paket widget lokal
  saat runtime.
- 🔤 **Overlay watch ringan** — profil low-end `app-quality-root` milik YouTube
  TV dibiarkan aktif secara default agar TV spek rendah tetap ringan (opsional
  lepas lewat `localStorage.setItem('ytmod_force_hq_ui', '1')`), latar hitam
  pekat pada metadata/kontrol dirapikan lewat CSS, lalu pill ikon di kanan
  disamakan dengan gaya tombol transparan normal YouTube. Teks tetap
  memakai bayangan halus standar YouTube supaya terbaca di atas video terang.
- ⏻ **Tombol Exit berfungsi** — tombol **Exit** remote menutup aplikasi dengan
  benar lewat `tizen.application.getCurrentApplication().exit()`, bukan
  meninggalkan jendela zombie.
- 🕒 **Jam digital** — jam HH:MM kecil di pojok kanan atas (waktu lokal device).
  Tekan tombol **Merah** di remote untuk toggle ON/OFF; statusnya diingat di
  `localStorage` (`ytmod_clock_enabled`).
- ⚡ **Loader pure-ES5** — `loader.js` berjalan di Tizen 5.0+ tanpa Rust/WASM.
  Loader fetch `youtube.com/tv`, parse HTML, menyisipkan script mod ke jendela
  popup, dan menyetel User-Agent Cobalt 26 lewat Tizen WebSetting supaya YouTube
  Shorts muncul di Tizen 10 / Chromium 130.
- 📦 **Satu paket `.wgt`** — widget Tizen siap pasang (profil `tv-samsung`),
  sudah tersedia di [halaman rilis](https://github.com/arifstia/youtube-mod-rust/releases/latest).

### 🎮 Tombol remote

| Tombol | Aksi |
|---|---|
| **Exit** | Tutup aplikasi (`tizen.application`) |
| **Merah** | Toggle jam digital ON/OFF |
| **Hijau** | Toggle SponsorBlock ON/OFF |
| **Kuning** | Buka/tutup menu pengaturan (Pemblokiran, Pemutaran, Karaoke, Tampilan, Shorts, Sistem) |
| **Hijau** (tahan 1 dtk) | Buka menu pengaturan (cadangan kalau Kuning tidak terkirim) |
| **Biru** | Muat ulang YouTube TV dengan injeksi segar |

### ⌨️ Navigasi menu pengaturan

| Tombol | Aksi |
|---|---|
| **Atas / Bawah** | Pindah tab (sidebar) atau baris (konten) |
| **Kanan / OK** | Masuk tab, buka submenu, toggle switch, atau naikkan nilai |
| **Kiri** | Turunkan nilai (`Kualitas`, `Kecepatan`, `Sleep`, `Sinkron lirik`, `Volume mikrofon`); diabaikan di baris aksi (`Reset`, `Tutup`, `Kembali`) |
| **Kembali / Esc** | Dari submenu/konten ke sidebar, atau tutup menu |

## 📲 Cara instalasi

### Opsi A — Apps2Samsung (disarankan, sekali klik)

[Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) adalah sideloader
sekali klik untuk Samsung Tizen TV, proyektor, dan smart monitor. Aplikasi ini
mencari TV, membuat sertifikat signing, menandatangani, lalu memasang `.wgt` —
tanpa perlu Tizen Studio. Tersedia untuk Windows, Linux, macOS, Android,
iPhone, dan CLI.

1. **Aktifkan Developer Mode di TV** — buka **Apps**, ketik **1 2 3 4 5** pakai
   remote (di Tizen 10: **Apps → App Settings** dulu, baru ketik kodenya),
   nyalakan **Developer Mode**, isi **Host PC IP** dengan IP perangkat yang
   menjalankan Apps2Samsung, lalu restart TV. Panduan lengkap:
   [Apps2Samsung FAQ → Developer Mode](https://github.com/Apps2Samsung/Apps2Samsung/wiki/FAQ#-how-to-enable-developer-mode-on-your-tv).
2. **Pasang Apps2Samsung** di perangkat yang akan melakukan instalasi:
   - **Windows** — `winget install Apps2Samsung.Apps2Samsung`, atau
     `-win-x64.zip` dari [Releases](https://github.com/Apps2Samsung/Apps2Samsung/releases)
   - **Linux** — `.deb`, `.rpm`, AppImage, atau `.tar.gz` dari Releases (x64 / ARM64)
   - **macOS** — `-macos-arm64.dmg` atau `-macos-x64.dmg` dari Releases
   - **Android** — [Obtainium](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/Apps2Samsung/Apps2Samsung),
     repo F-Droid `https://apps2samsung.com/fdroid/repo`, atau APK dari Releases
   - **iPhone** — lewat [SideStore](https://docs.sidestore.io), source
     `https://apps2samsung.com/sidestore/apps.json`
   - **Terminal** — `apps2samsung-cli` dari Releases
3. **Download widget-nya** — `youtube-mod-rust.wgt` dari
   [rilis terbaru](https://github.com/arifstia/youtube-mod-rust/releases/latest).
4. **Buka Apps2Samsung**, pilih TV kamu, pilih **`.wgt` milik sendiri** (file
   yang baru diunduh) lalu tekan **Install**. Instalasi pertama akan meminta
   login Samsung sekali untuk membuat sertifikat signing; sertifikat itu
   dipakai ulang untuk instalasi berikutnya.
5. Jalankan **YouTube Mod Rust** dari daftar Apps di TV, pilih
   **Opsi lainnya → Tonton sebagai tamu** (atau login), lalu nikmati YouTube TV
   tanpa iklan.

Lebih suka terminal? CLI-nya melakukan hal yang sama:

```bash
apps2samsung-cli scan
apps2samsung-cli install youtube-mod-rust.wgt --tv 192.168.1.50
```

### Opsi B — Instal manual (Tizen Studio / CLI)

Paket `.wgt`-nya **unsigned**. Kalau memasang tanpa Apps2Samsung, tanda tangani
dulu dengan sertifikat Samsung di Tizen Studio / Tizen CLI, lalu kirim ke TV
lewat SDB. Widget menargetkan profil `tv-samsung` (Tizen 5.0+). TV Orsay
(sebelum 2015) tidak didukung.

### 🎮 Setelah terpasang

- Jalankan **YouTube Mod Rust**, pilih **Opsi lainnya → Tonton sebagai tamu**
  (atau login).
- Remote: **Merah** = jam ON/OFF, **Hijau** = SponsorBlock ON/OFF,
  **Kuning** = menu pengaturan, **Biru** = muat ulang dengan injeksi segar,
  **Exit** = tutup aplikasi.

## 📦 Identitas paket (`config.xml`)

| Field | Nilai |
|---|---|
| Nama | `YouTube Mod Rust` |
| Widget id | `https://github.com/arifstia/youtube-mod-rust` |
| Application id | `AyYTRust01.YouTubeModRust` |
| Package | `AyYTRust01` |
| Version | `2.5.1` |
| Profile | `tv-samsung` (required Tizen 5.0+) |

## 👤 Tentang proyek ini

**YouTube Mod Rust adalah proyek orisinal buatan saya sendiri.** Loader pure-ES5
(`loader.js`) dan TV user script (`tv_user.js` —
SponsorBlock, blokir request iklan, menu pengaturan, karaoke, mikrofon/hapus
vokal, kontrol Shorts, shortcut remote), manifest Tizen, serta skrip build/paket
semuanya ditulis untuk repo ini oleh [arifstia](https://github.com/arifstia).

- **Bukan fork** dari proyek lain, dan bukan pembungkus script milik orang lain.
- **Tidak ada script pihak ketiga yang dimuat saat runtime** — seluruh mod
  (loader + TV user script) ikut di dalam `.wgt`.
- File Rust lama diarsipkan di `archive/rust-legacy/` untuk referensi dan tidak
  dipakai oleh build pure-ES5 saat ini.
- Layanan eksternal yang dihubungi hanya YouTube (`youtube.com/tv`), API publik
  SponsorBlock (`sponsor.ajay.app`) untuk segmen skip crowd-sourced, dan LRCLIB
  (`lrclib.net`) untuk lirik karaoke tersinkron.
- Lisensi MIT, © 2026 arifstia.

## ⚙️ Cara kerja

1. `index.html` memuat `loader.js` (`<script src="loader.js">`) dan menampilkan
   ikon aplikasi dengan status "Memuat YouTube..." / "Loading YouTube...".
   Loader otomatis menjalankan YouTube setelah jeda singkat, atau saat halaman
   diklik / tombol OK ditekan.
2. Jika **Tampilkan Shorts** aktif (default), loader memanggil
   `tizen.websetting.setUserAgentString` dengan User-Agent Cobalt 26. Ini membuat
   YouTube TV menyajikan UI Shorts di Tizen 10 / Chromium 130; pemanggilan
   dilewati jika API tidak tersedia.
3. Loader mengambil `tv_user.js` lewat XHR (di-cache setelah load pertama),
   fetch `https://www.youtube.com/tv`, parse HTML dengan `DOMParser`, lalu
   menambahkan dua script inline ke `<head>`: perbaikan URL/hash
   `history.replaceState` dan TV user script (`tv_user.js`: patch `JSON.parse`
   pembuang iklan, jam, SponsorBlock, blokir request iklan, menu pengaturan,
   karaoke, kontrol Shorts, shortcut Hijau/Biru).
4. Popup `about:blank` bernama `yttv_app` dibuka, lalu dokumen hasil serialisasi
   ditulis ke dalamnya lewat `document.open()/write()/close()`.
5. Loader mendengarkan event `message` (`{action: 'exit'}` / `{action: 'reload'}`)
   dan tombol remote (Enter menjalankan, tombol Exit keluar), serta menjalankan
   watchdog tiap 3 detik (setelah masa tenggang 8 detik) yang menjalankan ulang
   popup jika jendela tertutup atau kehilangan `tizen`. Menekan Exit menutup
   popup dan memanggil `tizen.application.getCurrentApplication().exit()`;
   tombol Biru mengirim `{action: 'reload'}` yang membuka ulang popup dengan
   injeksi segar.

## 🗂️ Struktur proyek

| File | Fungsi |
|---|---|
| `loader.js` | Loader pure-ES5: Cobalt UA, fetch/parse/injeksi script, popup window, watchdog |
| `tv_user.js` | TV user script aktif yang dibundel ke `.wgt`: blokir iklan, jam, SponsorBlock, menu pengaturan, karaoke, mikrofon/hapus vokal, kontrol Shorts, shortcut tombol |
| `index.html` | Halaman loader (`<script src="loader.js">`) + layar status |
| `config.xml` | Manifest Tizen widget |
| `icon.png` | Ikon aplikasi (512×512) |
| `screenshot.png` | Screenshot loader menampilkan YouTube TV + jam |
| `settings-menu.png` | Screenshot menu pengaturan di TV (panel apung gelap semi-transparan v2.5.1) |
| `build.sh` | Salin file statis ke `dist/`, lalu paketkan `.wgt` |
| `package.py` | Zip folder `dist/` menjadi `.wgt` |
| `archive/rust-legacy/` | Arsip loader Rust/WASM lama (tidak dipakai build saat ini) |

## 🔨 Build dari source

Prasyarat: `bash` dan Python 3. Tidak perlu toolchain Rust atau `wasm-bindgen`.

```bash
bash build.sh        # menghasilkan youtube-mod-rust.wgt (unsigned)
```

`build.sh` menyalin `config.xml`, `icon.png`, `index.html`, `loader.js`, dan
`tv_user.js` ke `dist/`. Jika `terser` tersedia, kedua file ES5 diminifikasi;
jika tidak, file asli dipakai tanpa perubahan. Setelah itu `package.py`
dijalankan untuk membuat widget.

Implementasi Rust/WASM lama hanya disimpan di `archive/rust-legacy/`; folder
tersebut tidak diperlukan untuk build atau instalasi widget saat ini.

Hasil build:

- `youtube-mod-rust.wgt` — paket widget unsigned
- `dist/` — `config.xml`, `icon.png`, `index.html`, `loader.js`, `tv_user.js`

Untuk instalasi, tanda tangani `youtube-mod-rust.wgt` dengan sertifikat Samsung
melalui Apps2Samsung (disarankan) atau Tizen Studio/CLI. Jangan commit file
sertifikat atau password; pola `*.p12` dan `*.pwd` sudah diabaikan Git.

## 📝 Catatan

- Perilaku runtime bergantung pada `youtube.com/tv`, API SponsorBlock
  (`sponsor.ajay.app`), dan LRCLIB (`lrclib.net`). Konten YouTube mengikuti yang
  disajikan server YouTube.
- Pemanggilan API Tizen (`tizen.websetting`, `tizen.application`,
  `tizen.tvinputdevice`) dilakukan langsung dari JavaScript.
- Proyek ini tidak berafiliasi dengan Google/YouTube/Samsung.

## 🙏 Ucapan terima kasih

Hanya layanan pihak ketiga yang dipakai proyek ini:

- [SponsorBlock](https://sponsor.ajay.app/) — API publik dan data segmen
  kontribusi komunitas yang dipakai untuk skip.
- [LRCLIB](https://lrclib.net) — API lirik tersinkron publik untuk mode karaoke.

Tidak ada pustaka JavaScript pihak ketiga yang dibundel; loader dan TV user
script memakai ES5 murni serta API Web/Tizen standar.

## Traktir Kopi

Jika mod ini bermanfaat, Anda bisa mendukung pengembangannya di sini. Terima kasih!

<p align="left">
  <img src="assets/buy-me-a-coffee.jpg" alt="Buy Me a Coffee" width="240" />
</p>

## 📄 Lisensi

[MIT](LICENSE)
