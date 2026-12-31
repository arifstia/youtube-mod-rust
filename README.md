<div align="center">

<img src="icon.png" alt="YouTube Mod Rust icon" width="128" height="128">

# YouTube Mod Rust

**Ad-free YouTube TV with SponsorBlock, Full Audio DSP, Karaoke lyrics, and handy remote shortcuts — built lightweight for Samsung Tizen TVs (5.0+).**

Made by [arifstia](https://github.com/arifstia) · **FREE — not for sale** · [CC BY-NC 4.0](LICENSE) © 2026

[![Release](https://img.shields.io/github/v/release/arifstia/youtube-mod-rust?style=for-the-badge&color=e11d48)](https://github.com/arifstia/youtube-mod-rust/releases/latest)
[![License](https://img.shields.io/github/license/arifstia/youtube-mod-rust?style=for-the-badge&color=2563eb)](LICENSE)
[![JavaScript ES5](https://img.shields.io/badge/JavaScript-ES5-f7df1e?style=for-the-badge&logo=javascript&logoColor=black)](loader.js)
[![Tizen tv-samsung](https://img.shields.io/badge/Tizen-tv--samsung-1428a0?style=for-the-badge)](config.xml)

[English](README.md) | [Bahasa Indonesia](README.id.md)

![YouTube Mod settings menu over YouTube TV — phone-frame floating panel with modern SVG icons and Dynamic Island credit by: ar_sep v2.5.7](settings-menu.png)

</div>

## What's Inside

- **No ads (including QR shopping panels)** — Blocks video ads, ad trackers, and the purple shopping/product QR side panels on both regular videos and Shorts.
- **Automatic sponsor skipping (SponsorBlock)** — Automatically skips sponsored segments, intros, outros, and self-promotion using community data from [SponsorBlock](https://sponsor.ajay.app/). Press **Green** on your remote to turn it on or off anytime.
- **Full Audio DSP (Soundbar-style)** — Built-in **5-band Equalizer** (`60` / `250` / `1k` / `4k` / `12k Hz`), soundbar presets (`Off` / `Music` / `Movie` / `Dialog` / `Night` / `Custom`), **Bass Boost** (`0` / `+3` / `+6` / `+9 dB`), **Cinema Dialog Mode**, and a **Real-Time Compressor** (`Off` / `Soft` / `Night`).
- **Built-in Karaoke mode** — Displays synced lyrics (via [LRCLIB](https://lrclib.net)), adjustable lyric timing and size, smoother **10-step vocal cut** (`10%`–`100%`), and optional microphone monitoring.
- **Audio Only mode (black screen)** — Press **0** on your remote to turn the screen black while music keeps playing — great for listening at night or saving power.
- **Cobalt 27 (Exp) TV identity preset** — Adds an experimental 4th identity (`Cobalt/27.lts.30.1041523-gold`, `Starboard/18`, Samsung `KANTSU2E` profile) alongside `Cobalt`, `Samsung Cobalt 25`, and `Native Tizen`, plus automatic Tizen version detection via `tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version')`.
- **Phone-frame menu with 5 themes** — Compact floating menu with modern SVG icons, a Dynamic Island pill (`by: ar_sep v2.5.7`), 5 selectable themes (**Midnight**, **Ocean**, **Purple**, **Crimson**, **Emerald**), and readable transparency modes (**Glass**, **Solid**, **Opaque**).
- **Fast remote controls** — Use **CH+ / CH-** or **Red** to jump forward/backward (`10s` / `30s` / `60s`) without pressing arrow keys repeatedly.
- **Lightweight & Tizen < 7 auto-detect** — Pure ES5 JavaScript (~`71 KB` minified `.wgt`) with SHA-256 integrity verification (`verifyIntegrity`). Automatically turns on **Light Mode** on first install for Tizen 6 and older TVs, and defaults to **English**.
- **8 languages included** — Full menus in **English** (default), **Indonesia**, **Melayu**, **Español**, **日本語**, **العربية** (automatic right-to-left layout), **Tiếng Việt**, and **ภาษาไทย**.

## Remote Control Shortcuts

| Button | Action |
| :--- | :--- |
| **Yellow** *(or hold Green)* | Open / close the YouTube Mod settings menu |
| **Green** | Toggle SponsorBlock on / off |
| **CH+ / CH-** | Jump forward / backward (`10` / `30` / `60` seconds) |
| **Red** | Jump forward by your chosen skip step |
| **0** | Toggle Audio Only (black screen) |
| **1** | Reload Karaoke lyrics |
| **Rewind** | Undo the last SponsorBlock skip (within 8 seconds) |
| **Blue** | Reload the app |

## Settings Menu (10 Tabs)

- **Blocking** — Ad blocker, SponsorBlock toggle & categories, hide shopping/product QR overlays, hide channel watermark, hide Super Thanks/Gift/Super Chat, hide end screens, and hide comments.
- **Playback** — Lock video quality (`Auto` / `4K` / `1440p` / `1080p` / `720p`), subtitles, autoplay next, playback speed (`0.75×`–`2×`), sleep timer, Audio Only mode, Aggressive buffering, Remote seek step (`CH+`/`RED`), Volume Booster (`100%`–`200%`), and Pillarbox video.
- **Karaoke** — Karaoke toggle, reload lyrics, timing sync, lyric size, plain-text auto-scroll speed, vocal cut mode & 10-step strength (`10%`–`100%`), microphone volume & echo.
- **Appearance** — On-screen clock, night screen dimmer, Cinema mode, mini progress bar, thumbnail quality, language (8 languages), **5 menu themes**, menu transparency (`Glass` / `Solid` / `Opaque`), font size, accent color, and fade effects.
- **Audio DSP** — Soundbar preset (`Off` / `Music` / `Movie` / `Dialog` / `Night` / `Custom`), Cinema Dialog mode, Bass Boost (`0`–`+9 dB`), Real-Time Compressor (`Off` / `Soft` / `Night`), 5-band Equalizer (`-9` to `+9 dB`), and Reset DSP.
- **Shorts** — Show or hide Shorts (keeps video quality sharp even when Shorts are hidden) and view localized Shorts diagnostics.
- **System** — Check for updates, performance mode (`Eco` / `Fast`), TV identity (`Cobalt` / `Samsung Cobalt 25` / `Cobalt 27 (Exp)` / `Native Tizen`), memory cleaner, Buy Me a Coffee QR, and Reset all settings.
- **Recycle Bin** — Diagnostic log viewer, clear diagnostic log, and clean memory now.
- **About** — Version info (`v2.5.7`), Check for Updates, active TV Identity, YouTube Client info, and Buy Me a Coffee QR.
- **Bug Report & Ideas** — Opens a direct 3-button QR modal (`QR GitHub`, `Telegram @Bian_Sep`, `Close`) pre-filled with mod version, YouTube client, TV Identity, and Tizen version.

## Installation

Download the latest unsigned `youtube-mod-rust.wgt` from [Releases](https://github.com/arifstia/youtube-mod-rust/releases/latest). Because the `.wgt` is **unsigned**, sign it with your own Samsung certificate using one of the three methods below.

### Option 1: Apps2Samsung (Recommended — GUI)

The easiest way to sign and sideload `.wgt` files on Windows, macOS, Linux, or Android.

1. Download **Apps2Samsung** from [Apps2Samsung Releases](https://github.com/Apps2Samsung/Apps2Samsung/releases) (or visit [apps2samsung.com](https://www.apps2samsung.com) / [GitHub repo](https://github.com/Apps2Samsung/Apps2Samsung)).
   - Windows quick install via winget:
     ```bash
     winget install Apps2Samsung.Apps2Samsung
     ```
2. Turn on **Developer Mode** on your Samsung TV (`Apps` → press `1 2 3 4 5` on the remote → enable Developer Mode → enter your PC/phone IP → reboot TV).
3. Open **Apps2Samsung**, enter your TV's IP address, select `youtube-mod-rust.wgt`, and click **Install** (it handles Samsung certificate signing automatically).

### Option 2: CLI (`apps2samsung-cli` or Tizen CLI)

For terminal users or Android Termux.

- **Using `apps2samsung-cli`**:
  1. Download the `apps2samsung-cli` binary for your platform from [Apps2Samsung Releases](https://github.com/Apps2Samsung/Apps2Samsung/releases).
  2. Connect to your TV (with Developer Mode enabled) and run the CLI tool to sign and push `youtube-mod-rust.wgt`.
- **Using Tizen CLI (`tizen`)**:
  1. Download the Tizen SDK / CLI tools from [Tizen Tools Download](https://samsungtizenos.com/tools-download/) (or [Tizen Studio](https://developer.samsung.com/smarttv/develop/tools/tizen-studio.html)).
  2. Connect, re-sign with your Samsung profile, and install:
     ```bash
     sdb connect <TV_IP>:26101
     tizen package -t wgt -s <YOUR_PROFILE> -o out -- youtube-mod-rust.wgt
     tizen install -n out/youtube-mod-rust.wgt -t <TV_DEVICE_ID>
     ```

### Option 3: Tizen Studio (Manual Signing)

1. Download and install [Tizen Studio](https://developer.samsung.com/smarttv/develop/tools/tizen-studio.html) (see also the [Samsung Tizen Developer Portal](https://developer.samsung.com/tizen)).
2. Install the **TV Extensions** and **Samsung Certificate Extension** via **Package Manager**.
3. Open **Device Manager**, connect to your TV's IP (with Developer Mode enabled).
4. Create a Samsung certificate profile in **Certificate Manager**.
5. Import/package `youtube-mod-rust.wgt` (or this source folder) with your certificate profile, then right-click → **Run As → Tizen Web Application** or install via Device Manager.

## Build from Source

You only need `bash` and Python 3 (`terser` is optional, used automatically to minify `loader.js` and `tv_user.js` to ~`71 KB` `.wgt`):

```bash
bash build.sh        # creates unsigned youtube-mod-rust.wgt
```

Files included in this repo:

| File | Purpose |
| :--- | :--- |
| `tv_user.js` | Main script: ad blocking, SponsorBlock, Full Audio DSP, Karaoke, remote keys, and 10-tab mod menu |
| `loader.js` | Starts YouTube TV with the right device identity and injects `tv_user.js` |
| `index.html` | App entry page |
| `config.xml` | Samsung Tizen app manifest |
| `build.sh` / `package.py` | Build scripts that minify (with `terser`) and package `youtube-mod-rust.wgt` |
| `settings-menu.png` | Screenshot of the on-TV settings menu |
| `screenshot.png` | Screenshot of YouTube TV running with the mod |

## Project Info

| Item | Value |
| :--- | :--- |
| Version | `2.5.7` |
| Platform | Samsung Tizen TV 5.0+ |
| Language | Pure ES5 JavaScript |
| License | [CC BY-NC 4.0](LICENSE) (Free / Non-Commercial) |

## Notes & Credits

- This project is **FREE / non-commercial** under **CC BY-NC 4.0** — **not for sale** (`dilarang diperjualbelikan`). Source: https://github.com/arifstia/youtube-mod-rust
- This project is independent and not affiliated with Google, YouTube, or Samsung.
- Skip segments come from [SponsorBlock](https://sponsor.ajay.app/).
- Synced lyrics come from [LRCLIB](https://lrclib.net).
- Old Rust/WASM loader files remain in `archive/rust-legacy/` for reference only and are not used by current builds.

## Buy Me a Coffee

If this mod makes your TV experience better, feel free to support its development. Thank you!

<p align="left">
  <img src="assets/buy-me-a-coffee.jpg" alt="Buy Me a Coffee" width="240" />
</p>

## License

[Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)](LICENSE)

This project is **FREE** and may **not be sold** (`GRATIS — dilarang diperjualbelikan`). See [LICENSE](LICENSE).
