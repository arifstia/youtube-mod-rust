# YouTube Mod Rust (Tizen TV)

[English](README.md) | **Bahasa Indonesia**

Loader YouTube TV untuk Samsung Tizen TV, ditulis ulang dalam Rust dan
dikompilasi ke WebAssembly, lalu dipaketkan sebagai widget `.wgt`.

Proyek ini adalah bentuk “loader/wrapper”: aplikasi membuka `https://www.youtube.com/tv`
dan menyisipkan script Tizen (tombol Exit remote) serta modul
`@foxreis/tizentube` (jsdelivr) — bukan klien YouTube resmi.

![YouTube Mod Rust menampilkan YouTube TV, dengan jam digital di pojok kanan atas](screenshot.png)

## Fitur

- Loader Rust → WASM (`wasm-bindgen`, target `web`) di dalam paket Tizen `.wgt`.
- **Tanpa iklan (No ads)** — script injeksi mem-patch `JSON.parse` untuk membuang
  slot iklan (`adPlacements`, `adSlots`, `playerAds`, `adBreakHeartbeatParams`,
  `paidContentOverlay`) dari respons player. Tetap jalan bersama setelan
  **Ad Block** milik TizenTube (aktif secara default).
- Tombol **Exit** remote menutup aplikasi dengan benar (`tizen.application`).
- Jam digital kecil di pojok kanan atas (HH:MM, lokal device).
  - Toggle **ON/OFF** dengan tombol **Merah** (ColorF0Red) di remote.
  - Status disimpan di `localStorage` (`ytmod_clock_enabled`).
- Ikon aplikasi: `icon.png` (512×512).

## Identitas paket (`config.xml`)

- Nama: `YouTube Mod Rust`
- Widget id: `https://github.com/arifstia/youtube-mod-rust`
- Application id: `AyYTRust01.YouTubeModRust` (package `AyYTRust01`)
- Version: `1.2.0`
- Profile: `tv-samsung` (required Tizen 2.4+)

## Cara kerja

1. `index.html` memuat modul WASM (`./pkg/youtube_loader.js`).
2. Saat start, kode Rust mendaftarkan listener: klik halaman, `message`
   (`action === 'exit'`), dan interval 1500 ms yang memeriksa apakah jendela
   anak masih punya objek `tizen` (reload bila hilang).
3. Klik pada halaman membuka jendela popup `about:blank` bernama `app`,
   fetch `https://www.youtube.com/tv`, parse HTML, lalu menambahkan dua script
   ke `<head>`: script injeksi (`history.replaceState` URL/hash, patch
   `JSON.parse` pembuang iklan, tombol remote Exit/Merah, jam + toast) dan
   import `type="module"` untuk user script tizentube.
4. Dokumen hasil serialisasi ditulis ke popup lewat
   `document.open()/write()/close()`.
5. Menekan Exit mengirim `{action: 'exit'}` ke opener, yang menutup popup dan
   memanggil `tizen.application.getCurrentApplication().exit()`.

## Struktur

| File | Fungsi |
|---|---|
| `src/lib.rs` | Entry point crate |
| `src/loader.rs` | Logika loader (fetch/parse/sisipkan script/tulis ke window) |
| `src/scripts.rs` | Teks script injeksi + unit test |
| `index.html` | Glue pemuat WASM (`./pkg/youtube_loader.js`) |
| `config.xml` | Manifest Tizen widget |
| `icon.png` | Ikon aplikasi |
| `screenshot.png` | Screenshot loader menampilkan YouTube TV + jam |
| `build.sh` | Build WASM lalu paketkan `.wgt` |
| `package.py` | Zip folder `dist/` menjadi `.wgt` |

## Build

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

## Install (Samsung TV)

Paket `.wgt` yang dihasilkan **unsigned**. Untuk instalasi di TV, gunakan jalur yang
sesuai device kamu (mis. Tizen Homebrew / tab Upload) seperti pada paket `.wgt` unsigned
umumnya. Untuk jalur distribusi resmi/berbeda bisa diperlukan penandatanganan dengan
sertifikat Samsung lewat Tizen Studio/CLI.

Widget siap pakai dilampirkan pada
[rilis terbaru](https://github.com/arifstia/youtube-mod-rust/releases).

## Catatan

- Perilaku runtime bergantung pada `youtube.com/tv` dan CDN jsdelivr
  (`@foxreis/tizentube`). Konten YouTube mengikuti yang disajikan server YouTube.
- Pemanggilan API Tizen dilakukan lewat interop JS dari WASM (web-sys/js-sys).
- Proyek ini tidak berafiliasi dengan Google/YouTube/Samsung.

## Lisensi

[MIT](LICENSE)
