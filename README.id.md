<div align="center">

<img src="icon.png" alt="Ikon YouTube Mod Rust" width="128" height="128">

# YouTube Mod Rust

**YouTube TV bebas iklan dengan SponsorBlock, lirik Karaoke, dan pintasan remote praktis — dibuat ringan untuk TV Samsung Tizen (5.0+).**

Dibuat oleh [arifstia](https://github.com/arifstia) · MIT © 2026

[![Release](https://img.shields.io/github/v/release/arifstia/youtube-mod-rust?style=for-the-badge&color=e11d48)](https://github.com/arifstia/youtube-mod-rust/releases/latest)
[![License](https://img.shields.io/github/license/arifstia/youtube-mod-rust?style=for-the-badge&color=2563eb)](LICENSE)
[![JavaScript ES5](https://img.shields.io/badge/JavaScript-ES5-f7df1e?style=for-the-badge&logo=javascript&logoColor=black)](loader.js)
[![Tizen tv-samsung](https://img.shields.io/badge/Tizen-tv--samsung-1428a0?style=for-the-badge)](config.xml)

[English](README.md) | [Bahasa Indonesia](README.id.md)

![Menu pengaturan YouTube Mod di atas YouTube TV — panel apung gelap dengan enam tab ikon di bawah dan kredit by:ar_sep](settings-menu.png)

</div>

## Fitur Utama

- **Bebas iklan (termasuk panel QR belanja)** — Memblokir iklan video, pelacak iklan, dan panel produk/belanja berkode QR berwarna ungu di video biasa maupun Shorts.
- **Lewati sponsor otomatis (SponsorBlock)** — Otomatis melompati segmen sponsor, intro, outro, dan promosi diri menggunakan data komunitas dari [SponsorBlock](https://sponsor.ajay.app/). Tekan tombol **Hijau** di remote kapan saja untuk nyala/mati cepat.
- **Mode Karaoke bawaan** — Menampilkan lirik sinkron (via [LRCLIB](https://lrclib.net)), pengaturan ukuran dan sinkronisasi waktu lirik, pengurang vokal, dan pantauan mikrofon opsional.
- **Mode Audio Only (layar hitam)** — Tekan angka **0** di remote untuk mematikan layar menjadi hitam sementara suara tetap jalan — cocok untuk mendengarkan musik malam hari atau menghemat daya.
- **Penguat Volume (Volume Booster)** — Mengangkat suara video yang terlalu pelan (`100%` / `125%` / `150%` / `200%`) dengan pembatas lembut (*soft limiter*) supaya lebih keras tanpa pecah di speaker TV.
- **Pintasan remote cepat** — Gunakan **CH+ / CH-** atau tombol **Merah** untuk lompat maju/mundur (`10` / `30` / `60` detik) tanpa menekan arah kiri/kanan berkali-kali.
- **Ringan & ramah TV** — Ditulis dalam JavaScript ES5 murni tanpa layanan latar belakang berat, sehingga tetap lancar di TV Samsung Tizen 5.0+ dengan RAM terbatas.
- **8 bahasa lengkap** — Menu tersedia penuh dalam **Indonesia**, **English**, **Melayu**, **Español**, **日本語**, **العربية** (otomatis kanan-ke-kiri / RTL), **Tiếng Việt**, dan **ภาษาไทย**.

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

## Menu Pengaturan (6 Tab)

- **Blokir** — Pemblokir iklan, sakelar & kategori SponsorBlock, sembunyikan overlay belanja/produk QR, sembunyikan watermark channel, dan sembunyikan Super Thanks/Gift/Super Chat.
- **Putar** — Kunci kualitas video (`Auto` / `4K` / `1440p` / `1080p` / `720p`), subtitle, putar otomatis video berikutnya, kecepatan putar (`0.75×`–`2×`), timer tidur, Mode Audio Only, Buffer agresif, Lompat jarak (`CH+`/`RED`), dan Penguat volume (`100%`–`200%`).
- **Karaoke** — Sakelar karaoke, muat ulang lirik, sinkronisasi waktu, ukuran lirik, kecepatan gulir lirik polos, mode & kekuatan pengurang vokal, volume & gema mikrofon.
- **Tampilan** — Jam di layar, peredup layar malam, bahasa (8 bahasa), transparansi & ukuran huruf menu, 5 warna aksen, bar progres mini, Mode Bioskop, efek pudar, kualitas thumbnail, sembunyikan end screen, sembunyikan komentar, dan pillarbox video.
- **Shorts** — Tampilkan atau sembunyikan Shorts (kualitas video tetap tajam walau Shorts disembunyikan) dan info singkat status Shorts.
- **Sistem** — Cek pembaruan, mode performa (`Eco` / `Fast`), identitas TV (`Cobalt` / `Tizen Asli`), pembersih memori, log diagnostik, QR Traktir Kopi, dan Reset semua pengaturan.

## Cara Pasang

1. Unduh file `youtube-mod-rust.wgt` terbaru dari halaman [Releases](https://github.com/arifstia/youtube-mod-rust/releases/latest).
2. File `.wgt` sengaja dibuat **unsigned** — tanda tangani (*sign*) dulu dengan sertifikat Samsung milikmu menggunakan **Apps2Samsung** (disarankan) atau Tizen Studio / CLI.
3. Pasang file `.wgt` yang sudah di-sign ke TV Samsung Tizen (Tizen 5.0 ke atas).

## Build dari Kode Sumber

Cukup siapkan `bash` dan Python 3 (`terser` opsional untuk memperkecil ukuran file):

```bash
bash build.sh        # menghasilkan youtube-mod-rust.wgt (unsigned)
```

File utama di repositori ini:

| File | Kegunaan |
| :--- | :--- |
| `tv_user.js` | Skrip utama: blokir iklan, SponsorBlock, Karaoke, Volume Booster, tombol remote, dan menu pengaturan |
| `loader.js` | Menjalankan YouTube TV dengan identitas perangkat yang sesuai lalu menyuntikkan `tv_user.js` |
| `index.html` | Halaman awal aplikasi |
| `config.xml` | Manifes aplikasi Samsung Tizen |
| `build.sh` / `package.py` | Skrip pengemasan menjadi `youtube-mod-rust.wgt` |
| `settings-menu.png` | Screenshot menu pengaturan di layar TV |
| `screenshot.png` | Screenshot YouTube TV saat mod aktif |

## Info Proyek

| Keterangan | Nilai |
| :--- | :--- |
| Versi | `2.5.3` |
| Platform | Samsung Tizen TV 5.0+ |
| Bahasa Kode | JavaScript ES5 murni |
| Lisensi | [MIT](LICENSE) |

## Catatan & Kredit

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

[MIT](LICENSE)
