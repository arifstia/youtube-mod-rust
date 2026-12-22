<div align="center">

<img src="icon.png" alt="YouTube Mod Rust icon" width="128" height="128">

# YouTube Mod Rust

**Ad-free, SponsorBlock-powered YouTube TV for Samsung Tizen TVs — written in Rust, compiled to WebAssembly, packaged as a `.wgt` widget.**

Made by [arifstia](https://github.com/arifstia) · MIT © 2026

[![Release](https://img.shields.io/github/v/release/arifstia/youtube-mod-rust?style=for-the-badge&color=e11d48)](https://github.com/arifstia/youtube-mod-rust/releases/latest)
[![License](https://img.shields.io/github/license/arifstia/youtube-mod-rust?style=for-the-badge&color=2563eb)](LICENSE)
[![Rust → WASM](https://img.shields.io/badge/Rust-%E2%86%92%20WASM-dea584?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tizen tv-samsung](https://img.shields.io/badge/Tizen-tv--samsung-1428a0?style=for-the-badge)](config.xml)

[English](README.md) | [Bahasa Indonesia](README.id.md)

![The YouTube Mod settings menu over YouTube TV, with the digital clock in the top-right corner](settings-menu-v239.png)

</div>

## ✨ What you get

- 🚫 **No ads** — two layers, both in our own injected code:
  - the injected script patches `JSON.parse` to strip `adPlacements`,
    `adSlots`, `playerAds`, `adBreakHeartbeatParams` and `paidContentOverlay`
    from player responses;
  - the TV user script drops `fetch`/XHR requests to known ad hosts
    (`doubleclick.net`, `googlesyndication.com`, `googleadservices.com`,
    `adservice.google.com`, `2mdn.net`).
- ⏭ **SponsorBlock** — fetches skip segments for the current video from
  `sponsor.ajay.app` and auto-skips them. Categories enabled by default:
  `sponsor`, `selfpromo`, `interaction`, `intro`, `outro`, `preview`,
  `music_offtopic` (`filler` off). Toggle with the **Green** button; overrides
  are stored in `localStorage` (`ytmod_sb_enabled`, `ytmod_sb_categories`).
- ⚙️ **Settings menu on the TV (4 tabs)** — press **Yellow** (or hold **Green**
  for 1 second, or open **YouTube Mod** inside YouTube's Settings menu) to open
  a translucent sidebar overlay navigable with the remote (`Up/Down` to select,
  `Right/OK` to open/toggle, `Left/Right` to adjust values, `Back` to go back).
  Uses `transform: translateY()` scrolling with a custom scrollbar so long lists
  scroll reliably on Samsung Tizen TV browsers:
  - **🛡 Blocking** — ad blocker status, SponsorBlock toggle, per-category
    submenu, and active segment count.
  - **▶ Playback** — video quality lock (`Auto` / `1080p` / `720p`, switching
    back to `Auto` unlocks player quality), subtitle toggle, autoplay next,
    playback speed (`0.75×`–`2×`), and sleep timer (`15` / `30` / `60` / `90` min).
  - **🎤 Karaoke** — dedicated tab for karaoke mode, per-video lyrics sync,
    reload lyrics, vocal cut mode (`Seimbang` / `Agresif` / `Total`), vocal
    removal strength, microphone monitoring, and microphone volume.
  - **🎨 Appearance** — digital clock toggle, thumbnail quality (`360p` /
    `720p` / `1080p`), menu language (`Indonesia` / `English`), reset settings,
    and close.
- 🎤 **Karaoke mode** — synced lyrics from [LRCLIB](https://lrclib.net) shown
  over the video (current line large, next line dimmed), matched by video title
  and duration, with per-video sync offset (`-5.0s` to `+5.0s` in `0.5s` steps).
  Loading retries automatically with timeouts, and **Reload lyrics** re-fetches
  the current video on demand.
- 🎚️ **Vocal cut & microphone** — Mid/Side Web Audio removal with three modes:
  **Balanced** (`250 Hz – 4.2 kHz`), **Aggressive** (`175 Hz – 5.8 kHz`,
  default) and **Total** (pure L-R, keeping only sub-bass below `120 Hz`),
  using cascaded 24 dB/oct filters, makeup gain and a limiter. Includes live
  microphone monitoring through the TV speakers with adjustable gain.
- 🖼️ **Sharper thumbnails** — YouTube TV's small `ytimg` thumbnails are upgraded
  to high resolution (`360p` / `720p` / `1080p`, selectable), including `srcset`,
  CSS background tiles, recycled elements and thumbnails inside shadow DOM,
  with automatic fallback when a size is unavailable.
- 🧩 **Own TV user script** — no external CDN or third-party script: everything
  lives in `src/tv_user.js` and is embedded into the WASM at compile time.
- 🔤 **Clean watch overlay** — YouTube TV's low-end `app-quality-root` profile
  (which paints solid black boxes behind the title, channel metadata, metadata
  dots, timestamps and controls) is stripped, and the right-hand icon pill is
  matched to YouTube's normal translucent button style. Text keeps YouTube's
  standard soft shadow so it stays readable over bright frames.
- ⏻ **Working Exit button** — the remote's **Exit** key closes the app properly
  via `tizen.application.getCurrentApplication().exit()` instead of leaving a
  zombie window behind.
- 🕒 **Digital clock** — small `HH:MM` clock in the top-right corner (device
  local time). Press the **Red** button on the remote to toggle it ON/OFF; the
  state is remembered in `localStorage` (`ytmod_clock_enabled`).
- 🦀 **Rust → WASM loader** — the whole loader (fetch, HTML parse, script
  injection, window handling) is Rust compiled with `wasm-bindgen`.
- 📦 **Single `.wgt` package** — drop-in Tizen widget (`tv-samsung` profile),
  prebuilt on the [releases page](https://github.com/arifstia/youtube-mod-rust/releases/latest).

### 🎮 Remote buttons

| Button | Action |
|---|---|
| **Exit** | Close the app (`tizen.application`) |
| **Red** | Toggle the digital clock ON/OFF |
| **Green** | Toggle SponsorBlock ON/OFF |
| **Yellow** | Open/close the settings menu (Blocking, Playback, Karaoke, Appearance) |
| **Green** (hold 1s) | Open the settings menu (fallback if Yellow is not delivered) |
| **Blue** | Reload YouTube TV with a fresh injection |

### ⌨️ Settings menu navigation

| Key | Action |
|---|---|
| **Up / Down** | Move between tabs (sidebar) or rows (content) |
| **Right / OK** | Enter tab, open submenu, toggle switch, or increase value |
| **Left** | Decrease value (`Quality`, `Speed`, `Sleep`, `Lyrics sync`, `Mic volume`); ignored on action rows (`Reset`, `Close`, `Back`) |
| **Back / Esc** | Return from submenu/content to sidebar, or close the menu |

## 📲 Installation

### Option A — Apps2Samsung (recommended, one click)

[Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) is a one-click
sideloader for Samsung Tizen TVs, projectors and smart monitors. It finds the
TV, creates the signing certificate, signs and installs the `.wgt` — no Tizen
Studio needed. It runs on Windows, Linux, macOS, Android and iPhone, and ships
a CLI.

1. **Enable Developer Mode on your TV** — open **Apps**, type **1 2 3 4 5**
   with the remote (on Tizen 10: **Apps → App Settings** first, then type the
   code), switch **Developer Mode** on, set **Host PC IP** to the IP of the
   device running Apps2Samsung, then restart the TV. Full guide:
   [Apps2Samsung FAQ → Developer Mode](https://github.com/Apps2Samsung/Apps2Samsung/wiki/FAQ#-how-to-enable-developer-mode-on-your-tv).
2. **Install Apps2Samsung** on the device that will do the install:
   - **Windows** — `winget install Apps2Samsung.Apps2Samsung`, or the
     `-win-x64.zip` from [Releases](https://github.com/Apps2Samsung/Apps2Samsung/releases)
   - **Linux** — `.deb`, `.rpm`, AppImage or `.tar.gz` from Releases (x64 / ARM64)
   - **macOS** — `-macos-arm64.dmg` or `-macos-x64.dmg` from Releases
   - **Android** — [Obtainium](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/Apps2Samsung/Apps2Samsung),
     the F-Droid repo `https://apps2samsung.com/fdroid/repo`, or the APK from Releases
   - **iPhone** — via [SideStore](https://docs.sidestore.io), source
     `https://apps2samsung.com/sidestore/apps.json`
   - **Terminal** — `apps2samsung-cli` from Releases
3. **Download the widget** — `youtube-mod-rust.wgt` from the
   [latest release](https://github.com/arifstia/youtube-mod-rust/releases/latest).
4. **Open Apps2Samsung**, pick your TV, choose **your own `.wgt`** (the file
   you just downloaded) and press **Install**. The first install signs you in
   to Samsung once to create the signing certificate; it is reused for every
   install after that.
5. Launch **YouTube Mod Rust** from the TV's Apps list, pick
   **Other options → Watch as guest** (or sign in), and enjoy ad-free YouTube TV.

Prefer the terminal? The CLI does the same thing:

```bash
apps2samsung-cli scan
apps2samsung-cli install youtube-mod-rust.wgt --tv 192.168.1.50
```

### Option B — Manual install (Tizen Studio / CLI)

The `.wgt` is **unsigned**. If you install it without Apps2Samsung, sign it
with a Samsung certificate in Tizen Studio / Tizen CLI, then push it to the TV
over SDB. The widget targets the `tv-samsung` profile (Tizen 6.5+). Orsay TVs
(before 2015) are not supported.

### 🎮 After installing

- Launch **YouTube Mod Rust**, pick **Other options → Watch as guest** (or sign
  in).
- Remote: **Red** = clock ON/OFF, **Green** = SponsorBlock ON/OFF,
  **Yellow** = settings menu, **Blue** = reload with fresh injection,
  **Exit** = close the app.

## 📦 Package identity (`config.xml`)

| Field | Value |
|---|---|
| Name | `YouTube Mod Rust` |
| Widget id | `https://github.com/arifstia/youtube-mod-rust` |
| Application id | `AyYTRust01.YouTubeModRust` |
| Package | `AyYTRust01` |
| Version | `2.4.5` |
| Profile | `tv-samsung` (required Tizen 6.5+) |

## 👤 About this project

**YouTube Mod Rust is my own original project.** The Rust loader (`src/loader.rs`,
`src/scripts.rs`), the injected ad-block and clock script, the TV user script
(`src/tv_user.js` — SponsorBlock, ad-request blocking, the settings menu,
karaoke, microphone/vocal removal, remote shortcuts), the Tizen manifest, and
the build/package scripts were all written for this repository by
[arifstia](https://github.com/arifstia).

- **Not a fork** of any other project, and not a wrapper around someone else's
  script.
- **No third-party script is loaded at runtime** — the whole mod (loader +
  TV user script) ships inside the WASM and the `.wgt`.
- The only external services it talks to are YouTube (`youtube.com/tv`), the
  public SponsorBlock API (`sponsor.ajay.app`) for crowd-sourced skip segments,
  and LRCLIB (`lrclib.net`) for synced karaoke lyrics.
- MIT licensed, © 2026 arifstia.

## ⚙️ How it works

1. `index.html` loads the WASM module (`./pkg/youtube_loader.js`).
2. On start, the Rust code registers listeners: page click, `message`
   (`action === 'exit'`, `action === 'reload'`), and a 1500 ms interval that
   checks whether the child window still exposes `tizen` (reloads if it
   disappeared).
3. Clicking the page opens an `about:blank` popup window named `app`, fetches
   `https://www.youtube.com/tv`, parses the HTML, and appends two inline
   scripts to `<head>`: the core injected script (URL/hash
   `history.replaceState`, ad-stripping `JSON.parse` patch, Exit/Red remote
   keys, clock + toast) and our TV user script (`src/tv_user.js`: SponsorBlock,
   ad-request blocking, settings overlay, karaoke, Green/Blue shortcuts).
4. The serialized document is written into the popup via
   `document.open()/write()/close()`.
5. Pressing Exit posts `{action: 'exit'}` to the opener, which closes the popup
   and calls `tizen.application.getCurrentApplication().exit()`; Blue posts
   `{action: 'reload'}` which re-opens the popup with fresh injection.

## 🗂️ Project structure

| File | Purpose |
|---|---|
| `src/lib.rs` | Crate entry point |
| `src/loader.rs` | Loader logic (fetch/parse/inject script/write to window) |
| `src/scripts.rs` | Injected core script text (no-ads patch, clock, keys) + unit tests |
| `src/tv_user.js` | TV user script: SponsorBlock, ad-request blocking, settings menu, karaoke, mic/vocal removal, shortcuts |
| `index.html` | WASM loader glue (`./pkg/youtube_loader.js`) |
| `config.xml` | Tizen widget manifest |
| `icon.png` | App icon (512×512) |
| `screenshot.png` | Screenshot of the loader running YouTube TV + clock |
|  `settings-menu-v239.png` | Screenshot of the on-TV settings menu |
| `build.sh` | Build WASM, then package the `.wgt` |
| `package.py` | Zip the `dist/` folder into a `.wgt` |

## 🔨 Build from source

Prerequisites: `rustup` (minimal profile), the `wasm32-unknown-unknown` target,
and the `wasm-bindgen` CLI at the same version as in `Cargo.lock` (currently
0.2.130).

```bash
export PATH="$HOME/.cargo/bin:$HOME/.local/bin:$PATH"
bash build.sh        # produces youtube-mod-rust.wgt (unsigned)
cargo test           # script template unit tests
```

`build.sh` points `CARGO_TARGET_DIR` to `$HOME/.cache/youtube-dummy-rust-target`
and limits `CARGO_BUILD_JOBS=1` (safe for resource-constrained devices).

Build output:

- `youtube-mod-rust.wgt` — the unsigned widget package
- `dist/` — static files + `dist/pkg/youtube_loader.js` + `youtube_loader_bg.wasm`

## 📝 Notes

- Runtime behaviour depends on `youtube.com/tv`, the SponsorBlock API
  (`sponsor.ajay.app`) and LRCLIB (`lrclib.net`). YouTube content is whatever
  the YouTube servers serve.
- Tizen API calls are made through JS interop from WASM (web-sys/js-sys).
- This project is not affiliated with Google/YouTube/Samsung.

## 🙏 Acknowledgements

Only third-party services and libraries this project builds on:

- [SponsorBlock](https://sponsor.ajay.app/) — the public API and
  community-contributed segment data used for skipping.
- [LRCLIB](https://lrclib.net) — the public synced-lyrics API used by karaoke mode.
- [wasm-bindgen](https://github.com/rustwasm/wasm-bindgen) with `web-sys`/`js-sys`
  — the Rust ↔ JS bridge.
- [Rust](https://www.rust-lang.org/) and the WebAssembly toolchain.

## 📄 License

[MIT](LICENSE)
