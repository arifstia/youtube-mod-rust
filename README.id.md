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

![YouTube Mod Rust menampilkan YouTube TV, dengan jam digital di pojok kanan atas](screenshot.png)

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
- 🧩 **TV user script sendiri** — tanpa CDN eksternal atau script pihak ketiga:
  semuanya ada di `src/tv_user.js` dan di-embed ke WASM saat kompilasi.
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
| **Biru** | Muat ulang YouTube TV dengan injeksi segar |

## 🚀 Mulai cepat

1. Ambil `youtube-mod-rust.wgt` dari
   [rilis terbaru](https://github.com/arifstia/youtube-mod-rust/releases/latest).
2. Pasang di TV seperti paket `.wgt` unsigned umumnya (mis. Tizen Homebrew /
   tab Upload). Paketnya **unsigned** — untuk jalur distribusi resmi perlu
   sertifikat Samsung lewat Tizen Studio/CLI.
3. Jalankan **YouTube Mod Rust**, pilih **Opsi lainnya → Tonton sebagai tamu**
   (atau login), lalu nikmati YouTube TV tanpa iklan.
4. Tekan **Merah** untuk toggle jam, **Exit** untuk keluar.

## 📦 Identitas paket (`config.xml`)

| Field | Nilai |
|---|---|
| Nama | `YouTube Mod Rust` |
| Widget id | `https://github.com/arifstia/youtube-mod-rust` |
| Application id | `AyYTRust01.YouTubeModRust` |
| Package | `AyYTRust01` |
| Version | `2.0.0` |
| Profile | `tv-samsung` (required Tizen 2.4+) |

## 👤 Tentang proyek ini

**YouTube Mod Rust adalah proyek orisinal buatan saya sendiri.** Loader Rust
(`src/loader.rs`, `src/scripts.rs`), script injeksi pembuang iklan dan jam,
TV user script (`src/tv_user.js` — SponsorBlock, blokir request iklan, shortcut
remote), manifest Tizen, serta skrip build/paket semuanya ditulis untuk repo ini
oleh [arifstia](https://github.com/arifstia).

- **Bukan fork** dari proyek lain, dan bukan pembungkus script milik orang lain.
- **Tidak ada script pihak ketiga yang dimuat saat runtime** — seluruh mod
  (loader + TV user script) ikut di dalam WASM dan `.wgt`.
- Layanan eksternal yang dihubungi hanya YouTube (`youtube.com/tv`) dan API
  publik SponsorBlock (`sponsor.ajay.app`) untuk segmen skip crowd-sourced.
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
   iklan, shortcut Hijau/Biru).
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
| `src/tv_user.js` | TV user script: SponsorBlock, blokir request iklan, shortcut tombol |
| `index.html` | Glue pemuat WASM (`./pkg/youtube_loader.js`) |
| `config.xml` | Manifest Tizen widget |
| `icon.png` | Ikon aplikasi (512×512) |
| `screenshot.png` | Screenshot loader menampilkan YouTube TV + jam |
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

- Perilaku runtime bergantung pada `youtube.com/tv` dan API SponsorBlock
  (`sponsor.ajay.app`). Konten YouTube mengikuti yang disajikan server YouTube.
- Pemanggilan API Tizen dilakukan lewat interop JS dari WASM (web-sys/js-sys).
- Proyek ini tidak berafiliasi dengan Google/YouTube/Samsung.

## 🙏 Ucapan terima kasih

Hanya layanan dan pustaka pihak ketiga yang memang dipakai proyek ini:

- [SponsorBlock](https://sponsor.ajay.app/) — API publik dan data segmen
  kontribusi komunitas yang dipakai untuk skip.
- [wasm-bindgen](https://github.com/rustwasm/wasm-bindgen) serta `web-sys`/`js-sys`
  — jembatan Rust ↔ JS.
- [Rust](https://www.rust-lang.org/) dan toolchain WebAssembly.

## 📄 Lisensi

[MIT](LICENSE)
