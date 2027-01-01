# Changelog

All notable changes to this project are listed here in plain, easy-to-understand language.

## [2.5.9] - 2027-01-01

A lightweight quality-of-life update inspired by a GitHub feature request: **hide unnecessary tabs from the YouTube TV sidebar** right from one dedicated menu tab — without adding extra menu clutter or slowing down your TV.

### What's New
- **Renamed `Shorts` tab → `Sidebar Tabs` (`Tab Sidebar`)**: Keeps the main menu tidy at **11 tabs** while grouping all YouTube sidebar visibility controls in one place (available across all **8 languages**).
- **Per-tab sidebar toggles**: Choose whether to show or hide **Music**, **Movies**, **Gaming**, **Live**, **News**, **Sports**, and **Podcasts** (all shown by default so nothing disappears unexpectedly).
- **Core navigation stays protected**: **Search**, **Home**, **Library**, **Subscriptions**, and **Settings** are never hidden.

### How It Stays Fast & Accurate
- **JSON-level filtering by `browseId` & `iconType`**: Reuses the existing sidebar traversal inside `stripShortsAndAds()` with cached `localStorage` reads, so it stays lightweight and works reliably regardless of your TV's language.

## [2.5.8] - 2027-01-01

Rilis ini fokus pada satu hal yang banyak diminta orang tua: **memblokir channel tertentu langsung dari TV tanpa ribet**, lengkap dengan perlindungan PIN yang ramah remot dan sudah dites seharian penuh di TV Samsung — aman, lancar, tanpa lag.

### Yang Baru
- **Tab baru `Blokir Channel` (tab ke-11 di menu utama)**: Kini bisa menyembunyikan channel tertentu secara lokal di TV lengkap dengan daftar blokir, opsi buka blokir satu per satu, dan **Hapus semua blokir**. Tersedia penuh dalam **8 bahasa** mengikuti bahasa menu.
- **PIN 4 digit anti-macet di remot**: Input angka memakai baris menu bawaan (*Kiri/Kanan* untuk ganti digit, *OK* untuk lanjut) sehingga tidak bentrok dengan tombol navigasi TV. Saat pertama kali membuat atau mengganti PIN, pengguna diminta **konfirmasi ulang PIN** agar tidak salah ketik.
- **Pengaman salah PIN**: Jika salah memasukkan PIN 5 kali berturut-turut, menu otomatis terkunci sementara selama **5 menit**. Begitu menu ditutup atau dibuka ulang, status PIN kembali terkunci.
- **Bisa blokir dari halaman channel maupun video**: Mendeteksi channel baik dari halaman channel (`c4TabbedHeaderRenderer`) maupun video yang sedang diputar.
- **Auto-reload setelah blokir/buka blokir**: YouTube langsung memuat ulang dengan aman lewat `postMessage` (atau kembali ke Beranda) agar perubahan langsung terasa.

### Diperbaiki & Dioptimalkan
- **Channel terblokir benar-benar hilang di Beranda & History**: Menggabungkan filter JSON cepat (`CH_SKIP` + cache teks `localStorage` supaya hemat CPU) dengan sapuan CSS ringan (`.ytmod-ch-hidden` / `chSweepDom()`), lalu otomatis muncul lagi saat blokir dibuka.
- **Lebih aman saat video terblokir diputar**: Video langsung dihentikan dan dialihkan ke Beranda tanpa memicu tombol `Escape` yang kadang memunculkan dialog keluar aplikasi di beberapa TV Tizen.
- **Teruji pemakaian harian**: Sudah dites 1 hari penuh di TV Samsung dengan hasil stabil dan tanpa lag.

## [2.5.7] - 2026-12-30

### What's New
- **Experimental `Cobalt 27` TV Identity preset**: Added **`Cobalt 27 (Exp)`** (`Cobalt/27.lts.30.1041523-gold`, `Starboard/18`, Samsung `KANTSU2E` / `UA50UE100FKXXD` / `2103.1` profile) as a 4th cycle option (`Cobalt` → `Samsung Cobalt 25` → **`Cobalt 27 (Exp)`** → `Native Tizen`).
- **Complete 8-language translations**: Added `uaCobalt27` across all 8 languages.

## [2.5.6] - 2026-12-30

A targeted **Cobalt / Samsung Cobalt 25** compatibility, cleanup, and performance update — removing leftover Shorts sidebar gaps and feed shelves, stripping **Shopping**, **Super Thanks / Gift**, and **Comments** directly at the JSON layer (using verified live Samsung TV payload shapes), adding lightweight performance controls, a built-in Changelog viewer, an optional developer inspector, and polishing the **About** tab.

### What's New
- **Lighter animations (`Performance mode`)** *(System tab)*: Disables heavy transitions, animations, and box-shadows using **scoped selectors** (`.m-shell`, `.mcard`, `.mtab`, `.msw`, `.mknob`, `.m-notch-txt`, `ytlr-tile-renderer`, `ytlr-guide-entry-renderer`, `ytlr-shelf-renderer`) instead of a global `*` rule so navigation stays genuinely fast on low-RAM TVs and older Tizen versions.
  - Automatically centers **`by: ar_sep v2.5.6`** inside the Dynamic Island pill when **Lighter animations** is enabled.
- **Built-in Changelog viewer** *(About tab)*: Compact bilingual (**ID / EN**) modal showing recent release notes directly on the TV screen (`Close`, outside click, **OK**, **Back**, or **Esc**).
- **Active element inspector (`Debug mini`)** *(System tab)*: Optional floating green overlay (zero CPU cost when OFF) showing the currently focused DOM element (`tag`, `aria-label`, `class`) and the latest 8 matched JSON key paths (`shopping`, `belanja`, `storefront`, `super thanks`, `comment`, `timelyActionRenderer`) with no account or token data.
- **Full 8-language translations**: Added `liteAnim`, `liteAnimSub`, `devInspect`, `devInspectSub`, `changelog`, and `changelogSub` across all 8 languages.

### Fixed
- **Shorts OFF on Cobalt & Samsung Cobalt 25**: Fixed the empty still-focusable sidebar gap between **Home** (`Beranda`) and **Library** (`Koleksi`) and the Home feed **Shorts** shelf that stayed visible.
  - Updated `stripShortsAndAds()` to traverse `guideRenderer`, `guideSectionRenderer`, `guideCollapsibleSectionEntryRenderer`, `pivotBarRenderer`, `browseResponse`, `response`, and arrays `guideEntries` / `guideItems` / `pivotBarItems` (depth raised from `7` to `10`).
  - Expanded `isShortsObject()` to catch `shelfRenderer` (`TVHTML5_SHELF_RENDERER_TYPE_SHORTS`, Shorts headers/icons/endpoints, `reelWatchEndpoint` / `TILE_CONTENT_TYPE_SHORTS` tile shelves), `richSectionRenderer`, and Cobalt 25/26 guide/pivot entries.
  - Hardened CSS fallback with `visibility:hidden`, `pointer-events:none`, `max-height:0`, `aria-hidden="true"`, and `tabindex="-1"` (cleanly restored when Shorts is turned back ON).
- **Hide Shopping / Products & Super Thanks / Gift**: Eliminated both visible icons and still-focusable text labels (`Belanja`, `Super Thanks`) at the JSON layer before YouTube TV builds its spatial-navigation focus map.
  - Fixed real Cobalt 25/26 payload parsing from live Samsung TV capture: `showEngagementPanelEndpoint.identifier` is an object `{ surface, tag }` (e.g. `tag: "shopping_panel_for_entry_point_9"`), not a string.
  - Added linear $O(N)$ `stripShopSuperDeep()` pass to remove `timelyActionRenderer` (`TIMELY_ACTION_TYPE_SHOPPING` and Super Thanks/Gift/PDG variants), `FEstorefront` store tiles, and matching `engagementPanels` entries.
  - Switched `collectBtnMeta()` to per-field label matching (`labels` array) with strict false-positive guards so normal videos and comments mentioning *"belanja"*, *"hadiah"*, or *"gift"* are never hidden.
- **Hide Comments**: Added `isCommentObject()` and JSON removal (`COMMENT` icons, `engagement-panel-comments` / `identifier.tag`, `commentsEntryPointHeaderRenderer`, `commentThreadRenderer`, `Comments` / `Komentar` buttons) plus stronger CSS fallbacks.

### Changed & Improved
- **Reorganized `About` (`Tentang`) tab**: Grouped the 3 action rows (**Check for Updates**, **Changelog**, **Buy Me a Coffee**) at the top and the 3 read-only system info rows (**YouTube Mod Rust**, **TV Identity**, **YouTube Client**) into one cleanly rounded card block at the bottom.
- **Updated `settings-menu.png`**: Included the refreshed menu screenshot in the source package.

## [2.5.5] - 2026-12-29

A focused polish, reliability, and usability update — fixing **Native Tizen** User-Agent restoration, adding the **Samsung Cobalt 25** preset, removing the **"Are you still watching?"** idle pause prompt, upgrading the mod menu to a clean **10-tab** layout with **About** and **Bug Report & Ideas**, and making **`Solid`** mode lighter on Tizen TVs.

### What's New
- **New `Bug Report & Ideas` tab (10th main menu tile)**: Clicking it opens a clean, remote-friendly **3-button QR modal** (`QR GitHub`, `Telegram`, `Close`) pre-filled with mod version (`v2.5.5`), YouTube client/version, active TV Identity, Tizen version, region, and recent logs.
  - **`QR GitHub`**: links to a pre-filled new issue in `github.com/arifstia/youtube-mod-rust/issues/new`.
  - **`Telegram`**: links directly to `https://t.me/Bian_Sep` with pre-filled report details.
  - Waits for **OK** before rendering a QR, automatically clears any previous QR when moving focus between buttons so you never scan the wrong one, and supports full D-pad + **Back/Esc** navigation.
- **New `About` tab**: Groups version info (`v2.5.5`), **Check for Updates**, active **TV Identity** status, **YouTube Client** info, and **Buy Me a Coffee** QR in one place.
- **Added `Samsung Cobalt 25` TV Identity**: Now cycles `Cobalt` → `Samsung Cobalt 25` → `Native Tizen`, matching the official Samsung Store 2025 TV profile (`Samsung/UA50UE100FKXXD/KANTSU2E/2025`, `Cobalt/25.lts.60.1035053-gold`) across all 8 languages.
- **Removed "Are you still watching?" idle pause prompt**: Automatically strips `youThereRenderer`, `youThereData`, `messages` idle-pause entries, `playabilityStatus.youThere`, and `youThere` popups in both `JSON.parse` and `fetch().json()` with zero extra DOM polling or observers.
- **Refreshed `index.html` splash screen**: Switched default text to English (`Loading YouTube...`), added `preconnect`/`dns-prefetch` to `youtube.com`, a lightweight CSS red loading bar, and `v2.5.5 • OK: Retry • Back: Exit`.
- **Safe official Samsung TV metadata in `config.xml`**: Added `use.accelerator=true`, `disable.webgl=true`, `compiled_cache_policy`, `app_support_continue_watching=true`, and `touch.device.support=enable`, plus updated description for **v2.5.5**.

### Changed & Improved
- **Reorganized submenu items**: Moved **Volume Booster** from **Playback** → **Audio DSP**, moved **Pillarbox** from **Playback** → **Appearance**, and moved **Check for Updates** / **Buy Me a Coffee** from **System** → **About**.
- **Lighter `Solid` transparency mode**: Removed `backdrop-filter: blur()` from base `.m-shell` and **`Solid`** mode (`rgba(..., 0.90)` without blur; blur is now kept only in **`Glass`** mode) for smoother menu navigation on TVs.
- **Complete 8-language translations**: Added `tabAbout`, `tabBug`, `uaSamsung`, `bugReport`, and `bugReportSub` across all 8 languages (`220/220` keys verified, zero missing).

### Fixed
- **Native Tizen User-Agent restoration (`loader.js`)**: Saves the TV's genuine `navigator.userAgent` (`ytmod_native_ua`) whenever not spoofed with `Cobalt/`, `SOV38`, `Sony_ATV_sdm845`, or `KANTSU2E`, and restores it (or clears to `''`) when switching back to **Native Tizen**.
- **Remote-control watchdog after account switch (`loader.js` & `tv_user.js`)**: Tracks `window.__ytmodAlive` and safely re-injects `tv_user.js` plus restores `appWin.focus()` if YouTube TV reloads on the same origin inside the popup, without interrupting cross-origin Google sign-in pages.
- **Full ES5 compatibility preserved**: Safe `try/catch` and `1500ms` timeout guards keep Samsung Tizen 5.0–6.5 TVs fully supported.

## [2.5.4] - 2026-12-28

A major UI redesign, audio upgrade, and reliability release built on the proven **v2.5.3** base — bringing a cleaner 8-tab phone-frame menu, full Soundbar-style Audio DSP, smart Tizen < 7 light-mode auto-detection, and a slimmer minified `.wgt` package.

### What's New
- **Phone-frame mod menu redesign (8 tabs)**: Vertically centered floating frame (`460px × 76vh`, max `86vh`) with top-aligned modern inline SVG icons inside gradient rounded-square tiles (replacing legacy emoji icons).
- **Dynamic Island credit**: Compact `156px` Dynamic Island pill at the top displaying `by: ar_sep v2.5.4` with a smooth right-to-left marquee.
- **5 selectable menu themes**: Switch between **Midnight**, **Ocean**, **Purple**, **Crimson**, and **Emerald** in **Appearance**.
- **New `Recycle Bin` tab**: Dedicated home for maintenance actions — **Diagnostic Log**, **Clear Diagnostic Log**, and **Clean Memory Now**.
- **Full Audio DSP (`Audio DSP` tab)**: Soundbar-style audio processing featuring:
  - **Soundbar Presets**: `Off`, `Music`, `Movie`, `Dialog`, `Night`, and `Custom`.
  - **5-Band Equalizer**: Interactive `60 Hz`, `250 Hz`, `1 kHz`, `4 kHz`, and `12 kHz` bands (`-9 dB` to `+9 dB`).
  - **Cinema Dialog Mode** & **Bass Boost** (`0` / `+3` / `+6` / `+9 dB`).
  - **Real-Time Compressor**: `Off`, `Soft`, and `Night` presets to tame loud spikes.
  - **Reset Audio DSP** action and smoother **10-step Vocal Cut** (`10%`–`100%`) in **Karaoke**.
- **Auto Light Mode on Tizen < 7**: Automatically enables lightweight mode on first install when running on Samsung Tizen 6 and older TVs.
- **English default on first install**: Fresh installations (and **Reset**) now default to English (`en`) across both the mod menu and launcher screen.
- **Categorized submenus**: Reorganized all menu items cleanly across **Blocking**, **Playback**, **Karaoke**, **Appearance**, **Audio DSP**, **Shorts**, **System**, and **Recycle Bin**.

### Removed / Lightened
- Removed the heavy SVG planet wallpaper and the home-screen speed bar (`1×`) for faster rendering and a cleaner layout.
- Minified release bundle (`loader.js` & `tv_user.js`) with `terser` (`--ecma 5 --compress --mangle`), shrinking the unsigned `.wgt` package to ~`60.9 KB` while keeping the source repo readable.

### Fixed
- **Menu transparency modes (`Glass` / `Solid` / `Opaque`)**: Fixed CSS specificity (`#ytmod-tv-menu#ytmod-tv-menu .m-shell`) so switching transparency actually updates the menu background, and tuned opacity/blur for readability over bright videos (`Glass` `0.68` + `blur(12px)`, `Solid` `0.86` + `blur(8px)`, `Opaque` `0.96` + `text-shadow`).
- **Audio DSP cleanup on Reset**: `resetSettings()` now calls `disconnectDspNodes()` so audio nodes are cleanly disconnected when resetting.
- **Shorts diagnostic localization**: Localized the 4 Shorts diagnostic status labels for Indonesian (`id`) and English (`en`).
- **TV Identity (`Cobalt` / `Native Tizen`) now persists on restart**: Syncs both YouTube storage and widget storage automatically via `postMessage` when changed, on startup, and on **Reset**.
- **Loading-screen language sync**: The launcher screen now follows the language you pick in the mod menu (`setLang` synced alongside `setUaMode`).
- **Preserved full v2.5.3 subtitle loading**: Kept `loadModule('captions')` and `createSubtitlesModuleIfNeeded` intact so turning subtitles on works reliably even on videos whose caption module has not loaded yet.

## [2.5.3] - 2026-12-27

A focused update to make video playback sharper and give 4K/HDR Samsung TV owners full control over picture quality.

### What's New
- **Added `4K (2160p)` and `1440p` Quality Options**: You can now lock video quality to `Auto`, `4K (2160p)`, `1440p`, `1080p`, or `720p` in the **Playback** tab.
- **TV Identity Switch (`Cobalt` / `Native Tizen`)**: New option in the **System** tab. If videos look soft or lower resolution on a 4K/HDR Samsung TV, switch to **Native Tizen** and reopen the app to use your TV's built-in identity.

### Improvements & Fixes
- **Stronger Video Quality Lock**: Calls both `setPlaybackQualityRange` and `setPlaybackQuality`, automatically picks the highest available resolution if your chosen target is missing, and re-locks quality if YouTube drops the resolution mid-video.
- **Complete 8-Language Translations**: Added the new TV Identity labels to all 8 supported languages (`188/188` menu items each, zero missing).

## [2.5.2] - 2026-12-27

A major update focused on everyday viewing comfort, stronger ad blocking, more languages, and smoother performance on Samsung Tizen TVs.

### What's New
- **Volume Booster (100% / 125% / 150% / 200%)**: Boosts quiet videos right from the **Playback** tab using a gentle built-in limiter so voices sound louder without distorting your TV speakers. Uses zero extra resources when left at `100%`.
- **Quick Remote Skip (`CH+` / `CH-` / Red)**: Jump forward or backward by `10`, `30`, or `60` seconds without pressing left/right repeatedly. Configure the step size in the **Playback** tab.
- **Aggressive Buffering**: Optional toggle in the **Playback** tab that asks the TV to load video data further ahead for smoother playback and fewer pauses.
- **Cleaner Viewing (Appearance tab)**:
  - **Hide end screens**: Removes suggestion cards and autoplay overlays at the end of a video.
  - **Hide comments**: Hides the comment panel and button for a cleaner screen.
  - **Pillarbox video**: Keeps the original video shape with black bars instead of cropping the edges.
- **2 New Languages (8 total)**: Added **Tiếng Việt** (`vi`) and **ภาษาไทย** (`th`), bringing full translations (183/183 menu items each) to Indonesian, English, Malay, Spanish, Japanese, Arabic (auto right-to-left), Vietnamese, and Thai.

### Better Ad Blocking & Video Quality
- **Blocks Shopping & QR Product Ads**: Removes those purple QR code product panels that appear beside regular videos and Shorts, alongside standard video ads.
- **Keeps Video Quality Sharp**: Updated the TV player identity so hiding Shorts no longer causes lower video resolution.
- **Faster & Lighter**: Ad cleanup now works directly on page data instead of copying it over and over, making home and video pages load faster on low-end TVs.

### Bug Fixes
- **Fixed `CH+`, `CH-`, and `0` buttons on TV remotes**: Registered these keys with Samsung Tizen so quick-skip (`CH+`/`CH-`) and **Audio Only mode** (`0`) actually respond when pressed.
- **Safer Volume Booster reset & errors**: Pressing **Reset** now immediately returns Volume Booster back to `100%`, and the TV shows a clear message if a video blocks audio processing.
- **More reliable playback commands**: Commands sent to the player now retry automatically if they fail while a video is still loading, and the ad cleaner never wraps itself twice.

## [2.5.1] - 2026-12-25

### Diubah (UI Menu Mod Panel Gelap Transparan Ringan)
- **Panel apung kanan gelap semi-transparan minimalis**: header ringkas (`YouTube MOD ●` + badge `v2.5.1` + tombol tutup `×`), kartu pengaturan membulat dengan sakelar *pill* dan chip nilai, 6 tab ikon horizontal di bawah (`Block`, `Play`, `Karaoke`, `Look`, `Shorts`, `System`), kredit `by:ar_sep · v2.5.1`, serta *gesture bar* tipis.
- **Ringan di TV Tizen 5.0**: menghapus widget dekoratif berat (status bar jam, *gauge* SVG, *quick toggle pill*, dan *dock*), menghapus `innerHTML` di `renderMenu()`, serta menjaga mode bawaan `Solid` tanpa *backdrop blur*.
- **Seluruh mode latar tetap transparan**: `Glass` (`rgba(18,22,32,0.62)` + `blur(6px)`), `Solid` default (`rgba(18,22,32,0.78)`), dan `Gelap Pekat` (`rgba(16,20,28,0.90)`).

### Diperbaiki
- **Karaoke auto-next gagal menemukan lirik**: menambahkan jeda tunggu ringan bila `author`/`duration` video baru belum siap serta 1× *auto-retry* sebelum mengunci status `'empty'` (tanpa mengubah logika pencarian maupun tempo lirik).
- **Navigasi remote bar tab bawah**: menyesuaikan tombol `Atas`/`Bawah` untuk tata letak 1 baris horizontal 6 tab di bawah (`Atas` masuk ke daftar pengaturan di atas, `Kiri`/`Kanan` pindah tab, `Bawah` dari baris terakhir daftar turun ke bar tab).
- **Subtitle tidak bisa dihidupkan**: `subtitlesOn()` kini memeriksa `isSubtitlesOn()` sekaligus `getOption('captions', 'track')`; `toggleSubtitles()` memanggil `loadModule('captions')`, memilih *track* terbaik (`pickBestCaptionTrack()`, prioritas bahasa aktif → Inggris → *track* pertama), menyetelnya via `setOption('captions', 'track', pick)` + `reload`, memperbarui status sakelar otomatis (`renderMenu()`), dan menampilkan toast jika video tidak memiliki subtitle.

### Dihapus
- **Menu `Buka Shorts (Uji)`** dihapus dari tab **Shorts** agar daftar lebih ringkas.
- **Perapian isi 6 tab menu**: menghapus baris duplikat `Tutup` (Tampilan) dan `shortsAdBlock` (Shorts), menggabung jumlah segmen SponsorBlock ke subtitle `SponsorBlock` (Blokir), meringkas `shortsDiag`, memindahkan `Reset` ke tab **Sistem**, merapikan urutan tab **Karaoke**, dan memindahkan teks `Diagnostic Log` / `memCleanRunSub` ke kamus `STR`.

### Ditambahkan
- **Mode Audio Only / Layar Hitam Penuh** (tab **Putar** & tombol `0`): menampilkan overlay hitam pekat sementara audio tetap berjalan; tekan `0`, `OK`, `Kembali`, atau klik layar untuk menyalakan kembali.
- **Mini Progress Bar + Penanda Segmen SponsorBlock** (tab **Tampilan**): garis tipis `2px` di tepi bawah layar lengkap dengan titik warna tiap segmen SponsorBlock.
- **Mode Bioskop (*Clean Watch*)** (tab **Tampilan**): menyembunyikan overlay judul, kartu info, *end screen*, dan chat live saat menonton.
- **Tema Warna Aksen Menu Mod** (tab **Tampilan**): pilihan **Merah**, **Putih**, **Biru**, **Hijau**, dan **Amber** untuk indikator tab aktif, tombol toggle, dan mini progress bar.
- **Bahasa Tambahan di I18N**: kini mendukung **Indonesia**, **English**, **Melayu (`ms`)**, **Español (`es`)**, **日本語 (`ja`)**, dan **العربية (`ar`, otomatis RTL)** dengan *fallback* aman ke EN/ID.
- **Batas Cache Otomatis SponsorBlock** (`SB_CACHE_MAX = 40`): mencegah pembengkakan memori pada TV Samsung Tizen 5.0 ber-RAM kecil.
- **Kecepatan Auto-Scroll Lirik Polos** (tab **Karaoke**): pilihan **Lambat (0.75×)**, **Normal (1×)**, dan **Cepat (1.35×)** untuk lirik LRCLIB tanpa *timestamp*.
- **Sembunyikan Watermark Channel** (tab **Blokir**): menghilangkan logo kecil / tombol subscribe di sudut video.
- **Menu `Traktir Kopi` / `Buy Me a Coffee` (tab Sistem)**: menampilkan *popup* kode QR secara *lazy* dari GitHub Raw (tanpa menambah beban RAM atau ukuran `.wgt`), tertutup dengan `OK`, `Kembali`, `Esc`, atau klik.
- **Mode Performa** (tab **Sistem**): pilihan **Hemat Daya** (interval pengecekan latar 1,5× lebih jarang) vs **Responsif** (interval standar).
- **Sembunyikan Tombol Super Thanks / Gift / Super Chat** (tab **Blokir**): merapikan layar putar dari tombol donasi (default aktif).

## [2.5.0] - 2026-12-25

### Diubah (Desain Menu Mod Minimalis Modern)
- **Tampilan menu mod didesain ulang menjadi panel kanan minimalis semi-transparan**: diposisikan sebagai *drawer* ringkas di sisi kanan layar (`~33%` lebar layar) dengan latar belakang sedikit transparan agar video tetap terlihat jelas; tab tersusun horizontal 3×2 rapi, pemisah *hairline* halus, animasi geser dari kanan, dan aksen merah YouTube (`#ff2e2e`) pada tab aktif serta *toggle switch*.
- **Header lebih bersih & lebih ringan**: menghapus efek 3D orbit, partikel, *underline* neon, dan `drop-shadow` bertumpuk (`yt3d-*`) dan menggantinya dengan badge merek horizontal sederhana agar navigasi jauh lebih ringan di Samsung Tizen 5.0+.
- **Daftar pengaturan rata (*flat rows*)**: baris tanpa kotak tebal dengan pemisah tipis, *pill* nilai minimalis, dan *scrollbar* ramping; tetap mendukung mode latar `Glass`, `Solid`, dan `Gelap Pekat` serta efek *fade*.

### Ditambahkan
- **Penyempurnaan navigasi menu mod (6 peningkatan UX)**:
  - Konfirmasi dua langkah untuk tombol **Reset** (`Tekan OK lagi dalam 5 detik`); tombol `Kanan` tidak lagi mengeksekusi reset secara tidak sengaja.
  - Menekan `Atas` dari baris pertama daftar otomatis mengembalikan fokus ke bar tab di atas.
  - Submenu **Kategori SponsorBlock** kini menampilkan *breadcrumb* judul (`‹ Kategori SponsorBlock`) serta baris `‹ Kembali` di bagian teratas.
  - Menu mengingat tab dan posisi baris terakhir selama sesi aktif.
  - Dukungan klik/pointer (`click`) pada tab, *breadcrumb*, dan setiap baris opsi.
  - Indikator posisi item (`1/9`) di header serta tombol lompat cepat `Ch+ / Ch-` (`Page Up / Page Down`) per 4 baris.
  - Klik di luar panel (area transparan) menutup menu otomatis, serta efek `:hover` halus untuk *air mouse* / touchpad.
  - Shortcut global (`Hijau`, `Biru`, `Rewind`) diisolasi dengan `!menuOpen()` agar tidak terpicu saat menu mod terbuka.
  - Blur mode `Glass` diringankan (`12px` → `8px`) agar lebih mulus di TV Tizen 5.0/5.5.
- **Tab Tampilan — Ukuran teks menu (`Kecil` / `Sedang` / `Besar`)**: pilihan ukuran huruf panel menu mod tersimpan di `localStorage` (`ytmod_menu_text_size`, default `Sedang`) dan menyesuaikan lebar panel secara otomatis agar tetap proporsional di TV.
- **Teks petunjuk & tipografi diperbesar dan dipercantik**: baris petunjuk (`Panah: pilih tab/opsi • OK: buka/ubah • Kembali: kembali`) kini lebih besar, terpusat, dan dibingkai pill halus agar mudah dibaca dari jarak jauh.

### Diperbaiki
- **SponsorBlock loop pada video musik (awal & akhir lagu)**:
  - Menambahkan pelacakan segmen yang sudah dilewati per video (`skippedSegments`), jeda pendinginan 1,2 detik (`skipCooldownUntil`), dan pengecekan `v.seeking` / `v.ended` / `v.readyState` agar *skip* tidak terpicu berulang kali saat TV masih *buffering* atau jatuh ke *keyframe* sebelumnya.
  - Menggabungkan segmen yang tumpang tindih atau berdekatan menjadi satu lompatan agar tidak memicu *skip* berantai.
  - Menjaga segmen di akhir video (`outro` / `music_offtopic`) agar tidak melompat melewati `v.duration` (di-*clamp* ke `duration - 0.25`) sehingga video selesai secara normal dan tidak kembali looping ke awal.
  - Memvalidasi segmen dari API (mengabaikan segmen invalid, berdurasi <= 0,25 detik, atau yang dimulai di ujung akhir video) serta mereset status saat ganti video, muat ulang segmen, atau reset pengaturan.
  - Memperbaiki *bug* variable shadowing di `skipTick()` (`var t = v.currentTime` menimpa fungsi translasi `t()`) yang menyebabkan `TypeError: t is not a function` saat menampilkan toast notifikasi *skip*.

## [2.4.9] - 2026-12-23

### Dioptimalkan (Performa Ringan untuk Smart TV)
- **Observer thumbnail lebih ringan**: menghapus pemantauan atribut `style` global dan `querySelectorAll('*')`; kini hanya memproses node baru (`addedNodes`) dan perubahan `src` pada `<img>`, dengan interval pengaman 8 detik (sebelumnya 2,5 detik).
- **Kurangi *forced reflow* & polling iklan/Shorts**: slot iklan eksplisit disembunyikan via CSS murni; `hideBrowseAdTiles` di-*throttle* 2 detik dengan cache panjang teks; `hasVisibleSponsoredBadge` dibatasi 250 node; `collapseShortsSidebarGap` memakai cache status; interval `shortsTick` diubah ke 800ms dan jam digital ke 15 detik.
- **Tampilan menu default lebih ringan**: mode transparansi menu default diubah ke **`Solid`** (tanpa `backdrop-filter: blur(14px)`). Di mode non-`Glass` atau saat efek fade mati, animasi `.yt3d-*`, orbit, partikel, dan `drop-shadow` bertumpuk dinonaktifkan lewat CSS.
- **Profil TV spek rendah (`app-quality-root`)**: dibiarkan aktif secara default agar TV lama/entry-level tetap ringan (tetap dapat di-override manual lewat `localStorage.setItem('ytmod_force_hq_ui', '1')`).
- **Satu wrapper `JSON.parse`**: menggabungkan dua lapisan monkey-patch `JSON.parse` menjadi satu wrapper tunggal dengan *early return* untuk nilai non-objek.
- **Minifikasi otomatis di `build.sh`**: menambahkan minifikasi ES5 via `terser` untuk `loader.js` dan `tv_user.js` (dengan fallback salin biasa jika `terser` tidak terpasang). Ukuran isi `.wgt` turun dari ~174 KB menjadi ~92 KB (~33 KB terkompresi).

### Diperbaiki
- **Toggle Jam Digital di menu mod**: menghubungkan `setClockEnabled()` langsung ke `renderClock()` melalui `syncClockFn` dan menyatukan logika tombol merah (`keyCode 403`) agar perubahan tampil seketika dari menu maupun remote.

## [2.4.8] - 2026-12-23

### Ditambahkan
- **Tab Tampilan — Transparansi Menu Mod**: pilihan `Glass`, `Solid`, atau `Gelap Pekat`.
- **Tab Tampilan — Efek Fade-In / Fade-Out Halus** untuk menu mod dan toast.
- **Tab Blokir — Sembunyikan Belanja / Produk di Video**: menyaring overlay dan kartu belanja di JSON maupun DOM.
- **Tab Sistem — Cek Update dari GitHub Release**: memeriksa versi terbaru di `arifstia/youtube-mod-rust`.
- **Tab Sistem — Mode Hemat Memori (Auto-Clean Cache DOM)**: membersihkan node iklan tersembunyi & membatasi ukuran cache internal secara berkala.

## [2.4.7] - 2026-12-23

### Diperbaiki
- **Blokir iklan Beranda/Browse (`Bersponsor • ...`, `Tekan lama untuk opsi iklan`) diperkuat**:
  - `stripShortsAndAds` kini menelusuri `tvBrowseRenderer`, `tvSurfaceContentRenderer`, `horizontalListRenderer`, `gridRenderer`, `itemSectionRenderer`, `tiles`, dan `continuationItems` hingga kedalaman lebih dalam agar kartu iklan di beranda terhapus sejak dari respons JSON sebelum dirender.
  - `isAdObject` kini mengenali lebih banyak renderer iklan YouTube TV (`adPlacementRenderer`, `promotedVideoRenderer`, `displayAdRenderer`, `brandVideoSingletonRenderer`, `TILE_CONTENT_TYPE_AD`, serta teks/URL `Bersponsor`, `Sponsored`, `Tekan lama untuk opsi iklan`, `aboutThisAd`, `yt.be/qr/`).
  - `hideBrowseAdTiles` kini memindai kartu `ytlr-tile-renderer` secara langsung (tidak lagi berhenti di 800 elemen tersembunyi) dan mengenali karakter bullet `•` (`\u2022`) maupun titik tengah `·` (`\u00b7`).

## [2.4.6] - 2026-12-22

### Diubah & Diperbarui
- **Migrasi ke loader pure-ES5 (dukungan Tizen 5.0+ hingga 10.0)**: tidak lagi memerlukan Rust/WASM sehingga lebih ringan, cepat dimuat, dan kompatibel dengan TV Samsung lama (Tizen 5.0+).
- **Dukungan YouTube Shorts via Cobalt 26 User-Agent**: Shorts muncul di TV Tizen 10.0 / Chromium 130.
- **Auto-reload saat toggle Shorts**: menghidupkan atau mematikan *Tampilkan Shorts* langsung menutup menu, menampilkan toast dwibahasa, lalu memuat ulang aplikasi otomatis agar sidebar bersih tanpa jarak kosong atau ikon tumpang tindih.
- **Perbaikan tombol Biru (reload)**: mencegah hang di layar *"Memuat YouTube..."* dan crash loop.
- **Toast & status Karaoke dwibahasa (ID/EN)** mengikuti pilihan bahasa di menu.
- **Pencocokan lirik Karaoke lebih ketat** agar tidak menampilkan lirik ngawur/tidak sesuai judul lagu.
- **Tanpa fitur auto-scroll Shorts** (dihapus atas permintaan).
- **ID Aplikasi tetap sama**: `AyYTRust01.YouTubeModRust` (`package="AyYTRust01"`), sehingga langsung menimpa versi lama tanpa membuat dua aplikasi di TV.
- **Ikon aplikasi baru** (`icon.png`).


## [2.4.5] - 2026-12-22

### Added

- 3D settings header: the sidebar title now renders "YouTube / Pengaturan Mod" with orbiting rings, floating particles and a glowing underline.
- Vocal cut modes: Balanced (250 Hz - 4.2 kHz), Aggressive (175 Hz - 5.8 kHz, default) and Total (L-R, sub-bass below 120 Hz kept), using cascaded 24 dB/oct filters, makeup gain and a safety limiter.
- "Muat ulang lirik / Reload lyrics" action in the Karaoke tab.

### Fixed

- Lyrics loading now tracks state, times out after 9 seconds, retries automatically (4 s / 8 s / 15 s / 25 s), aborts on video change, ignores stale video titles and skips empty LRC lines.
- Vocal removal reports AudioContext/CORS errors instead of failing silently, resumes a suspended AudioContext and checks the video element every second.
- Default vocal strength is now 100%.

## [2.4.4] - 2026-12-22

### Added

- Thumbnail quality setting (360p / 720p / 1080p, default 1080p) that upgrades ytimg thumbnails, including srcset, CSS background tiles, recycled elements and shadow DOM, with automatic fallback when a size is missing.
- Polished settings UI: glass panel, pill values, danger/info row styles and transitions.

### Fixed

- Removed a duplicate legacy menu stylesheet that overrode the new design, and restored the watch-overlay and karaoke CSS.

## [2.4.0] - 2026-12-22

### Added

- Ad-blocking toggle, screen dim level, lyrics font size, microphone echo and vocal-removal strength in the settings menu.
- Skip undo with the Rewind key (restores the position for 8 seconds after a skip).
- Plain-lyrics fallback when no synced lyrics exist, spread across the video duration.
- Loading and error status on the loader screen, and a version label in the settings sidebar.

### Fixed

- Better lyric matching: cleaner titles and author names, several query variants, and channel-name dedupe.

## [2.3.10] - 2026-12-22

### Changed

- Minimum Tizen version is now 6.5 (Chromium 80): the app is an ES module with WebAssembly and the wasm-bindgen glue uses optional chaining. Previously the manifest still said 2.4.

## [2.3.9] - 2026-12-21

### Fixed

- Vocal removal now uses a frequency-selective Mid/Side filter (keeps bass and highs, cancels only the center vocal band) and disconnects its audio nodes cleanly when toggled.

## [2.3.8] - 2026-12-21

### Changed

- New Karaoke tab: karaoke mode, lyrics sync, vocal removal, microphone and microphone volume are grouped there.

## [2.3.7] - 2026-12-21

### Changed

- The settings list now uses a custom transform-based scroller with its own scrollbar instead of native scrolling, so the last row stays visible on Tizen.

## [2.3.6] - 2026-12-21

### Fixed

- Direction-aware Left/Right for quality, speed, sleep timer and microphone gain.
- Turning subtitles off now goes through the player's own toggle.
- Karaoke status text only renders on the watch page and keeps its style.
- Settings injection checks the settings category list instead of the page title.
- Menu scroll timer no longer stacks.

## [2.3.5] - 2026-12-21

### Fixed

- The last card in the settings list (and in the category submenu) was clipped: the list now keeps a bottom margin and re-applies the scroll after layout settles.

## [2.3.4] - 2026-12-21

### Changed

- Settings panel reduced to 40% width and 62% height with a smaller type scale.

## [2.3.3] - 2026-12-21

### Changed

- Settings panel is half-width and translucent, with a smaller type scale.

### Fixed

- The settings list now scrolls to the last row (the list is the scroll container).

## [2.3.2] - 2026-12-21

### Changed

- Redesigned the on-TV settings overlay: category sidebar (Blocking / Playback / Appearance), card rows with switches, emoji labels, and a category submenu.

## [2.3.1] - 2026-12-21

### Added

- Per-video lyrics sync offset (0.5 s steps, -5 s to +5 s) in the settings menu.

### Fixed

- Prefer the LRCLIB result whose track duration is closest to the video, reducing mismatched lyrics.

## [2.3.0] - 2026-12-21

### Added

- Microphone input with monitoring through the TV speakers and adjustable gain.
- Vocal removal (center-channel cancellation) for karaoke playback.

## [2.2.1] - 2026-12-21

### Added

- The YouTube settings button ("Setelan") also opens the mod settings menu, on top of YouTube's own panel.

## [2.2.0] - 2026-12-21

### Added

- Karaoke mode: synced lyrics from LRCLIB over the video, toggled from the settings menu.

## [2.1.5] - 2026-12-21

### Added

- Player-level controls in the settings menu: video quality lock
  (1080p/720p), subtitle toggle, autoplay-next toggle and playback speed via
  YouTube's own player API.
- Categories are now a submenu, so the settings list fits a 720p TV screen
  without scrolling.

### Fixed

- Audio kept playing in the background after leaving the watch page when a
  quality switch had replaced the video element: every media element that ever
  played is tracked and paused.

### Changed

- Semantic selector fallbacks for metadata dots and timestamps.

## [2.1.2] - 2026-12-21

### Added

- Playback speed control (0.75×–2×) in the settings menu, persisted and
  re-applied to the video.
- Sleep timer (15/30/60/90 minutes) with the remaining time shown in the menu
  and automatic pause when it expires.
- Menu language switch (Indonesian/English), a reset-settings entry, and the
  active segment count on the SponsorBlock row.
- Scrollable settings list and a hold-Green fallback to open the menu when the
  Yellow key is not delivered.

## [2.1.1] - 2026-12-21

### Added

- On-TV settings menu: press **Yellow** to open an overlay that can toggle
  SponsorBlock, every skip category and the digital clock, navigable with the
  remote (Up/Down to pick, Left/Right/OK to change, Back to close).
- Menu changes are stored in `localStorage` and reload the skip segments for the
  current video.

### Fixed

- Tizen colour keys were registered with the wrong names (`ColorF0Green`,
  `ColorF0Yellow`, `ColorF0Blue`); only Red was correct. They are now registered
  as `ColorF0Red`, `ColorF1Green`, `ColorF2Yellow` and `ColorF3Blue`, so the
  Green/Yellow/Blue keys are actually delivered to the app.

## [2.0.2] - 2026-12-21

### Fixed

- Remaining black boxes on the watch screen: YouTube TV's low-end
  `app-quality-root` profile is stripped from the document, metadata separator
  dots and timestamps are made transparent, and the right-hand icon pill is
  matched to the normal translucent controls.

## [2.0.1] - 2026-12-21

### Fixed

- Black background behind the watch-overlay video title and channel metadata:
  `yt-formatted-string` backgrounds are transparent with a soft text shadow for
  readability over bright frames.

## [2.0.0] - 2026-12-21

### Changed

- Replaced the external TizenTube import with the project's own TV user script
  embedded in the WASM at compile time (no third-party CDN).

### Added

- SponsorBlock auto-skip with per-category defaults and `localStorage`
  overrides.
- Ad request blocking for `fetch`/XHR on top of the `JSON.parse` ad strip.
- Remote shortcuts: Red = clock, Green = SponsorBlock, Blue = reload.

## [1.2.0] - 2026-12-21

### Added

- Built-in no-ads `JSON.parse` patch and a project screenshot.

## [1.1.0] - 2026-12-17

### Added

- Initial release: Rust/WASM loader for YouTube TV on Tizen.
