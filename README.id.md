<div align="center">

<img src="icon.png" alt="Ikon YouTube Mod Rust" width="128" height="128">

# YouTube Mod Rust

**YouTube TV bebas iklan dengan SponsorBlock, DSP Audio Penuh, lirik Karaoke, dan pintasan remote praktis — dibuat ringan untuk TV Samsung Tizen (5.0+).**

Dibuat oleh [arifstia](https://github.com/arifstia) · **GRATIS — dilarang diperjualbelikan** · [CC BY-NC 4.0](LICENSE) © 2026

[![Release](https://img.shields.io/github/v/release/arifstia/youtube-mod-rust?style=for-the-badge&color=e11d48)](https://github.com/arifstia/youtube-mod-rust/releases/latest)
[![License](https://img.shields.io/github/license/arifstia/youtube-mod-rust?style=for-the-badge&color=2563eb)](LICENSE)
[![JavaScript ES5](https://img.shields.io/badge/JavaScript-ES5-f7df1e?style=for-the-badge&logo=javascript&logoColor=black)](loader.js)
[![Tizen tv-samsung](https://img.shields.io/badge/Tizen-tv--samsung-1428a0?style=for-the-badge)](config.xml)

[English](README.md) | [Bahasa Indonesia](README.id.md)

![Menu pengaturan YouTube Mod di atas YouTube TV — panel apung bingkai HP dengan ikon SVG modern dan Dynamic Island by: ar_sep v2.5.7](settings-menu.png)

</div>

## Fitur Utama

- **Bebas iklan (termasuk panel QR belanja)** — Memblokir iklan video, pelacak iklan, dan panel produk/belanja berkode QR berwarna ungu di video biasa maupun Shorts.
- **Lewati sponsor otomatis (SponsorBlock)** — Otomatis melompati segmen sponsor, intro, outro, dan promosi diri menggunakan data komunitas dari [SponsorBlock](https://sponsor.ajay.app/). Tekan tombol **Hijau** di remote kapan saja untuk nyala/mati cepat.
- **DSP Audio Penuh (ala soundbar)** — Dilengkapi **Equalizer 5-Band** (`60` / `250` / `1k` / `4k` / `12k Hz`), preset soundbar (`Off` / `Music` / `Movie` / `Dialog` / `Night` / `Custom`), **Bass Boost** (`0` / `+3` / `+6` / `+9 dB`), **Mode Dialog Bioskop**, dan **Kompresor Real-Time** (`Off` / `Soft` / `Night`).
- **Mode Karaoke bawaan** — Menampilkan lirik sinkron (via [LRCLIB](https://lrclib.net)), pengaturan ukuran dan sinkronisasi waktu lirik, **vocal cut 10 langkah lebih halus** (`10%`–`100%`), dan pantauan mikrofon opsional.
- **Mode Audio Only (layar hitam)** — Tekan angka **0** di remote untuk mematikan layar menjadi hitam sementara suara tetap jalan — cocok untuk mendengarkan musik malam hari atau menghemat daya.
- **Preset identitas TV Cobalt 27 (Exp)** — Menambah identitas ke-4 eksperimental (`Cobalt/27.lts.30.1041523-gold`, `Starboard/18`, profil Samsung `KANTSU2E`) di samping `Cobalt`, `Samsung Cobalt 25`, dan `Native Tizen`, plus deteksi otomatis versi Tizen lewat `tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version')`.
- **Menu bingkai HP & 5 tema** — Panel apung ringkas dengan ikon SVG modern, Dynamic Island (`by: ar_sep v2.5.7`), 5 pilihan tema (**Midnight**, **Ocean**, **Purple**, **Crimson**, **Emerald**), serta mode transparansi yang lebih jelas dibaca (**Glass**, **Solid**, **Opaque**).
- **Pintasan remote cepat** — Gunakan **CH+ / CH-** atau tombol **Merah** untuk lompat maju/mundur (`10` / `30` / `60` detik) tanpa menekan arah kiri/kanan berkali-kali.
- **Ringan & deteksi otomatis Tizen < 7** — JavaScript ES5 murni (~`71 KB` `.wgt` hasil minifikasi) dengan cek integritas SHA-256 (`verifyIntegrity`). Otomatis mengaktifkan **Mode Ringan** saat instalasi pertama pada TV Tizen 6 ke bawah, dan default bahasa awal **English**.
- **8 bahasa lengkap** — Menu tersedia penuh dalam **English** (default), **Indonesia**, **Melayu**, **Español**, **日本語**, **العربية** (otomatis kanan-ke-kiri / RTL), **Tiếng Việt**, dan **ภาษาไทย**.

## Pintasan Tombol Remote

| Tombol | Fungsi |
| :--- | :--- |
| **Kuning** *(atau tahan Hijau)* | Buka / tutup menu pengaturan YouTube Mod |
| **Hijau** | Nyalakan / matikan SponsorBlock |
| **CH+ / CH-** | Lompat maju / mundur (`10` / `30` / `60` detik) |
| **Merah** | Lompat maju sesuai jarak yang dipilih |
| **0** | Nyalakan / matikan Mode Audio Only (layar hitam) |
| **1** | Muat ulang lirik Karaoke |
| **Rewind** | Batalkan lompatan SponsorBlock terakhir (dalam 8 detik) |
| **Biru** | Muat ulang aplikasi |

## Menu Pengaturan (10 Tab)

- **Blocking / Blokir** — Pemblokir iklan, sakelar & kategori SponsorBlock, sembunyikan overlay belanja/produk QR, sembunyikan watermark channel, sembunyikan Super Thanks/Gift/Super Chat, sembunyikan end screen, dan sembunyikan komentar.
- **Playback / Putar** — Kunci kualitas video (`Auto` / `4K` / `1440p` / `1080p` / `720p`), subtitle, putar otomatis video berikutnya, kecepatan putar (`0.75×`–`2×`), timer tidur, Mode Audio Only, Buffer agresif, Lompat jarak (`CH+`/`RED`), Penguat volume (`100%`–`200%`), dan Pillarbox video.
- **Karaoke** — Sakelar karaoke, muat ulang lirik, sinkronisasi waktu, ukuran lirik, kecepatan gulir lirik polos, mode & kekuatan pengurang vokal 10 langkah (`10%`–`100%`), volume & gema mikrofon.
- **Appearance / Tampilan** — Jam di layar, peredup layar malam, Mode Bioskop, bar progres mini, kualitas thumbnail, bahasa (8 bahasa), **5 tema menu**, transparansi (`Glass` / `Solid` / `Opaque`), ukuran huruf, warna aksen, dan efek pudar.
- **Audio DSP** — Preset soundbar (`Off` / `Music` / `Movie` / `Dialog` / `Night` / `Custom`), Mode Dialog Bioskop, Bass Boost (`0`–`+9 dB`), Kompresor Real-Time (`Off` / `Soft` / `Night`), Equalizer 5-Band (`-9` s.d. `+9 dB`), dan Reset DSP.
- **Shorts** — Tampilkan atau sembunyikan Shorts (kualitas video tetap tajam walau Shorts disembunyikan) dan diagnostik Shorts terlokalisasi.
- **System / Sistem** — Cek pembaruan, mode performa (`Eco` / `Fast`), identitas TV (`Cobalt` / `Samsung Cobalt 25` / `Cobalt 27 (Exp)` / `Native Tizen`), pembersih memori, QR Traktir Kopi, dan Reset semua pengaturan.
- **Recycle Bin** — Log diagnostik, hapus log diagnostik, dan bersihkan memori sekarang.
- **About / Tentang** — Info versi (`v2.5.7`), Cek Pembaruan, status Identitas TV, info Klien YouTube, dan QR Traktir Kopi.
- **Bug Report & Saran** — Membuka langsung modal 3 tombol QR (`QR GitHub`, `Telegram @Bian_Sep`, `Tutup`) yang sudah terisi otomatis dengan versi mod, klien YouTube, Identitas TV, dan versi Tizen.

## Cara Pasang

Unduh file `youtube-mod-rust.wgt` terbaru dari halaman [Releases](https://github.com/arifstia/youtube-mod-rust/releases/latest). Karena file `.wgt` sengaja dibuat **unsigned**, tanda tangani (*sign*) dulu dengan sertifikat Samsung milikmu menggunakan salah satu dari tiga cara berikut.

### Opsi 1: Apps2Samsung (Disarankan — GUI)

Cara paling mudah untuk *sign* dan memasang `.wgt` dari Windows, macOS, Linux, maupun Android.

1. Unduh **Apps2Samsung** dari [Apps2Samsung Releases](https://github.com/Apps2Samsung/Apps2Samsung/releases) (atau kunjungi [apps2samsung.com](https://www.apps2samsung.com) / [repositori GitHub](https://github.com/Apps2Samsung/Apps2Samsung)).
   - Instal cepat di Windows via winget:
     ```bash
     winget install Apps2Samsung.Apps2Samsung
     ```
2. Aktifkan **Developer Mode** di TV Samsung (`Apps` → tekan `1 2 3 4 5` di remote → aktifkan Developer Mode → masukkan IP PC/HP → restart TV).
3. Buka **Apps2Samsung**, masukkan IP TV kamu, pilih `youtube-mod-rust.wgt`, lalu klik **Install** (sertifikat Samsung ditangani otomatis).

### Opsi 2: CLI (`apps2samsung-cli` atau Tizen CLI)

Cocok untuk pengguna terminal atau Termux di Android.

- **Menggunakan `apps2samsung-cli`**:
  1. Unduh biner `apps2samsung-cli` sesuai sistem operasi dari [Apps2Samsung Releases](https://github.com/Apps2Samsung/Apps2Samsung/releases).
  2. Hubungkan ke TV (Developer Mode aktif) lalu jalankan CLI untuk *sign* dan mengirim `youtube-mod-rust.wgt`.
- **Menggunakan Tizen CLI (`tizen`)**:
  1. Unduh Tizen SDK / CLI tools dari [Tizen Tools Download](https://samsungtizenos.com/tools-download/) (atau [Tizen Studio](https://developer.samsung.com/smarttv/develop/tools/tizen-studio.html)).
  2. Hubungkan ke TV, *re-sign* dengan profil Samsung kamu, lalu pasang:
     ```bash
     sdb connect <IP_TV>:26101
     tizen package -t wgt -s <NAMA_PROFIL> -o out -- youtube-mod-rust.wgt
     tizen install -n out/youtube-mod-rust.wgt -t <ID_PERANGKAT_TV>
     ```

### Opsi 3: Tizen Studio (Sign Manual)

1. Unduh dan pasang [Tizen Studio](https://developer.samsung.com/smarttv/develop/tools/tizen-studio.html) (lihat juga [Portal Developer Samsung Tizen](https://developer.samsung.com/tizen)).
2. Pasang **TV Extensions** dan **Samsung Certificate Extension** melalui **Package Manager**.
3. Buka **Device Manager**, lalu sambungkan ke IP TV kamu (pastikan Developer Mode aktif).
4. Buat profil sertifikat Samsung di **Certificate Manager**.
5. Impor/kemas `youtube-mod-rust.wgt` (atau folder kode sumber ini) memakai profil sertifikatmu, lalu pasang lewat **Run As → Tizen Web Application** atau Device Manager.

## Build dari Kode Sumber

Cukup siapkan `bash` dan Python 3 (`terser` opsional, otomatis dipakai untuk meminifikasi `loader.js` dan `tv_user.js` menjadi `.wgt` ~`71 KB`):

```bash
bash build.sh        # menghasilkan youtube-mod-rust.wgt (unsigned)
```

File utama di repositori ini:

| File | Kegunaan |
| :--- | :--- |
| `tv_user.js` | Skrip utama: blokir iklan, SponsorBlock, DSP Audio Penuh, Karaoke, tombol remote, dan menu 10 tab |
| `loader.js` | Menjalankan YouTube TV dengan identitas perangkat yang sesuai lalu menyuntikkan `tv_user.js` |
| `index.html` | Halaman awal aplikasi |
| `config.xml` | Manifes aplikasi Samsung Tizen |
| `build.sh` / `package.py` | Skrip minifikasi (via `terser`) dan pengemasan menjadi `youtube-mod-rust.wgt` |
| `settings-menu.png` | Screenshot menu pengaturan di layar TV |
| `screenshot.png` | Screenshot YouTube TV saat mod aktif |

## Info Proyek

| Keterangan | Nilai |
| :--- | :--- |
| Versi | `2.5.7` |
| Platform | Samsung Tizen TV 5.0+ |
| Bahasa Kode | JavaScript ES5 murni |
| Lisensi | [CC BY-NC 4.0](LICENSE) (Gratis / Non-Komersial) |

## Catatan & Kredit

- Proyek ini **GRATIS / non-komersial** di bawah **CC BY-NC 4.0** — **dilarang diperjualbelikan**. Sumber: https://github.com/arifstia/youtube-mod-rust
- Proyek ini independen dan tidak berafiliasi dengan Google, YouTube, maupun Samsung.
- Data segmen sponsor berasal dari [SponsorBlock](https://sponsor.ajay.app/).
- Lirik sinkron berasal dari [LRCLIB](https://lrclib.net).
- File loader Rust/WASM lama disimpan di `archive/rust-legacy/` sebagai arsip saja dan tidak dipakai pada build sekarang.

## Traktir Kopi

Jika mod ini bermanfaat untuk pengalaman menontonmu di TV, kamu bisa mendukung pengembangannya di sini. Terima kasih!

<p align="left">
  <img src="assets/buy-me-a-coffee.jpg" alt="Buy Me a Coffee" width="240" />
</p>

## Lisensi

[Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)](LICENSE)

Proyek ini **GRATIS** dan **dilarang diperjualbelikan**. Lihat [LICENSE](LICENSE).
