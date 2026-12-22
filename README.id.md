<div align="center">

<img src="icon.png" alt="Ikon YouTube Mod Rust" width="128" height="128">

# YouTube Mod Rust

**YouTube TV tanpa iklan + SponsorBlock untuk Samsung Tizen TV — ditulis dalam Rust, dikompilasi ke WebAssembly, dikemas jadi widget `.wgt`.**

Dibuat oleh [arifstia](https://github.com/arifstia) · MIT © 2026

[![Release](https://img.shields.io/github/v/release/arifstia/youtube-mod-rust?style=for-the-badge&color=e11d48)](https://github.com/arifstia/youtube-mod-rust/releases/latest)
[![Lisensi](https://img.shields.io/github/license/arifstia/youtube-mod-rust?style=for-the-badge&color=2563eb)](LICENSE)
[![Rust → WASM](https://img.shields.io/badge/Rust-%E2%86%92%20WASM-dea584?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tizen tv-samsung](https://img.shields.io/badge/Tizen-tv--samsung-1428a0?style=for-the-badge)](config.xml)

[English](README.md) | [Bahasa Indonesia](README.id.md)

![Menu pengaturan YouTube Mod di atas YouTube TV, dengan jam digital di pojok kanan atas](settings-menu-v239.png)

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
- ⚙️ **Menu pengaturan di TV (4 tab)** — tekan **Kuning** (atau tahan **Hijau**
  1 detik, atau buka **YouTube Mod** di menu Setelan YouTube) untuk membuka
  overlay sidebar transparan yang bisa dinavigasi remote (`Atas/Bawah` pilih,
  `Kanan/OK` buka/ubah, `Kiri/Kanan` sesuaikan nilai, `Kembali` balik):
  - **🛡 Pemblokiran** — status blokir iklan, toggle SponsorBlock, submenu per
    kategori, dan jumlah segmen aktif.
  - **▶ Pemutaran** — kunci kualitas video (`Auto` / `1080p` / `720p`), toggle
    subtitle, autoplay berikutnya, kecepatan putar (`0,75×`–`2×`), dan sleep
    timer (`15` / `30` / `60` / `90` menit).
  - **🎤 Karaoke** — tab khusus mode karaoke, sinkron lirik per video, muat
    ulang lirik, mode hapus vokal (`Seimbang` / `Agresif` / `Total`), kekuatan
    hapus vokal, mikrofon, dan volume mikrofon.
  - **🎨 Tampilan** — jam digital, kualitas thumbnail (`360p` / `720p` /
    `1080p`), bahasa menu (`Indonesia` / `English`), reset pengaturan, dan
    tutup.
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
  semuanya ada di `src/tv_user.js` dan di-embed ke WASM saat kompilasi.
- 🔤 **Overlay watch bersih** — profil low-end `app-quality-root` milik YouTube
  TV (yang memasang kotak hitam pekat di belakang judul, metadata channel, titik
  pemisah metadata, timestamp, dan tombol kontrol) dicabut, lalu pill ikon di
  kanan disamakan dengan gaya tombol transparan normal YouTube. Teks tetap
  memakai bayangan halus standar YouTube supaya terbaca di atas video terang.
- ⏻ **Tombol Exit berfungsi** — tombol **Exit** remote menutup aplikasi dengan
  benar lewat `tizen.application.getCurrentApplication().exit()`, bukan
  meninggalkan jendela zombie.
- 🕒 **Jam digital** — jam HH:MM kecil di pojok kanan atas (waktu lokal device).
  Tekan tombol **Merah** di remote untuk toggle ON/OFF; statusnya diingat di
  `localStorage` (`ytmod_clock_enabled`).
- 🦀 **Loader Rust → WASM** — seluruh loader (fetch, parse HTML, injeksi script,
  handle window) ditulis di Rust dan dikompilasi dengan `wasm-bindgen`.
- 📦 **Satu paket `.wgt`** — widget Tizen siap pasang (profil `tv-samsung`),
  sudah tersedia di [halaman rilis](https://github.com/arifstia/youtube-mod-rust/releases/latest).

### 🎮 Tombol remote

| Tombol | Aksi |
|---|---|
| **Exit** | Tutup aplikasi (`tizen.application`) |
| **Merah** | Toggle jam digital ON/OFF |
| **Hijau** | Toggle SponsorBlock ON/OFF |
| **Kuning** | Buka/tutup menu pengaturan (Pemblokiran, Pemutaran, Karaoke, Tampilan) |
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
lewat SDB. Widget menargetkan profil `tv-samsung` (Tizen 6.5+). TV Orsay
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
| Version | `2.4.5` |
| Profile | `tv-samsung` (required Tizen 6.5+) |

## 👤 Tentang proyek ini

**YouTube Mod Rust adalah proyek orisinal buatan saya sendiri.** Loader Rust
(`src/loader.rs`, `src/scripts.rs`), script injeksi pembuang iklan dan jam,
TV user script (`src/tv_user.js` — SponsorBlock, blokir request iklan, menu
pengaturan, karaoke, mikrofon/hapus vokal, shortcut remote), manifest Tizen,
serta skrip build/paket semuanya ditulis untuk repo ini oleh
[arifstia](https://github.com/arifstia).

- **Bukan fork** dari proyek lain, dan bukan pembungkus script milik orang lain.
- **Tidak ada script pihak ketiga yang dimuat saat runtime** — seluruh mod
  (loader + TV user script) ikut di dalam WASM dan `.wgt`.
- Layanan eksternal yang dihubungi hanya YouTube (`youtube.com/tv`), API publik
  SponsorBlock (`sponsor.ajay.app`) untuk segmen skip crowd-sourced, dan LRCLIB
  (`lrclib.net`) untuk lirik karaoke tersinkron.
- Lisensi MIT, © 2026 arifstia.

## ⚙️ Cara kerja

1. `index.html` memuat modul WASM (`./pkg/youtube_loader.js`).
2. Saat start, kode Rust mendaftarkan listener: klik halaman, `message`
   (`action === 'exit'`, `action === 'reload'`), dan interval 1500 ms yang
   memeriksa apakah jendela anak masih punya objek `tizen` (reload bila hilang).
3. Klik pada halaman membuka jendela popup `about:blank` bernama `app`,
   fetch `https://www.youtube.com/tv`, parse HTML, lalu menambahkan dua script
   inline ke `<head>`: script injeksi inti (`history.replaceState` URL/hash,
   patch `JSON.parse` pembuang iklan, tombol remote Exit/Merah, jam + toast)
   dan TV user script kita (`src/tv_user.js`: SponsorBlock, blokir request
   iklan, menu pengaturan, karaoke, shortcut Hijau/Biru).
4. Dokumen hasil serialisasi ditulis ke popup lewat
   `document.open()/write()/close()`.
5. Menekan Exit mengirim `{action: 'exit'}` ke opener, yang menutup popup dan
   memanggil `tizen.application.getCurrentApplication().exit()`; tombol Biru
   mengirim `{action: 'reload'}` yang membuka ulang popup dengan injeksi segar.

## 🗂️ Struktur proyek

| File | Fungsi |
|---|---|
| `src/lib.rs` | Entry point crate |
| `src/loader.rs` | Logika loader (fetch/parse/sisipkan script/tulis ke window) |
| `src/scripts.rs` | Teks script injeksi inti (patch no-ads, jam, tombol) + unit test |
| `src/tv_user.js` | TV user script: SponsorBlock, blokir request iklan, menu pengaturan, karaoke, mikrofon/hapus vokal, shortcut tombol |
| `index.html` | Glue pemuat WASM (`./pkg/youtube_loader.js`) |
| `config.xml` | Manifest Tizen widget |
| `icon.png` | Ikon aplikasi (512×512) |
| `screenshot.png` | Screenshot loader menampilkan YouTube TV + jam |
|  `settings-menu-v239.png` | Screenshot menu pengaturan di TV |
| `build.sh` | Build WASM lalu paketkan `.wgt` |
| `package.py` | Zip folder `dist/` menjadi `.wgt` |

## 🔨 Build dari source

Prasyarat: `rustup` (profil minimal), target `wasm32-unknown-unknown`, dan
`wasm-bindgen` CLI dengan versi yang sama seperti di `Cargo.lock` (saat ini 0.2.130).

```bash
export PATH="$HOME/.cargo/bin:$HOME/.local/bin:$PATH"
bash build.sh        # menghasilkan youtube-mod-rust.wgt (unsigned)
cargo test           # unit test template script
```

`build.sh` mengarahkan `CARGO_TARGET_DIR` ke `$HOME/.cache/youtube-dummy-rust-target`
dan membatasi `CARGO_BUILD_JOBS=1` (aman untuk device resource terbatas).

Hasil build:

- `youtube-mod-rust.wgt` — paket widget unsigned
- `dist/` — file statis + `dist/pkg/youtube_loader.js` + `youtube_loader_bg.wasm`

## 📝 Catatan

- Perilaku runtime bergantung pada `youtube.com/tv`, API SponsorBlock
  (`sponsor.ajay.app`), dan LRCLIB (`lrclib.net`). Konten YouTube mengikuti yang
  disajikan server YouTube.
- Pemanggilan API Tizen dilakukan lewat interop JS dari WASM (web-sys/js-sys).
- Proyek ini tidak berafiliasi dengan Google/YouTube/Samsung.

## 🙏 Ucapan terima kasih

Hanya layanan dan pustaka pihak ketiga yang memang dipakai proyek ini:

- [SponsorBlock](https://sponsor.ajay.app/) — API publik dan data segmen
  kontribusi komunitas yang dipakai untuk skip.
- [LRCLIB](https://lrclib.net) — API lirik tersinkron publik untuk mode karaoke.
- [wasm-bindgen](https://github.com/rustwasm/wasm-bindgen) serta `web-sys`/`js-sys`
  — jembatan Rust ↔ JS.
- [Rust](https://www.rust-lang.org/) dan toolchain WebAssembly.

## 📄 Lisensi

[MIT](LICENSE)
