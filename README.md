<div align="center">

<img src="icon.png" alt="YouTube Mod Rust icon" width="128" height="128">

# YouTube Mod Rust

**Ad-free YouTube TV with SponsorBlock, Karaoke lyrics, and handy remote shortcuts — built lightweight for Samsung Tizen TVs (5.0+).**

Made by [arifstia](https://github.com/arifstia) · MIT © 2026

[![Release](https://img.shields.io/github/v/release/arifstia/youtube-mod-rust?style=for-the-badge&color=e11d48)](https://github.com/arifstia/youtube-mod-rust/releases/latest)
[![License](https://img.shields.io/github/license/arifstia/youtube-mod-rust?style=for-the-badge&color=2563eb)](LICENSE)
[![JavaScript ES5](https://img.shields.io/badge/JavaScript-ES5-f7df1e?style=for-the-badge&logo=javascript&logoColor=black)](loader.js)
[![Tizen tv-samsung](https://img.shields.io/badge/Tizen-tv--samsung-1428a0?style=for-the-badge)](config.xml)

[English](README.md) | [Bahasa Indonesia](README.id.md)

![YouTube Mod settings menu over YouTube TV — dark floating panel with six bottom icon tabs and credit by:ar_sep](settings-menu.png)

</div>

## What's Inside

- **No ads (including QR shopping panels)** — Blocks video ads, ad trackers, and the purple shopping/product QR side panels on both regular videos and Shorts.
- **Automatic sponsor skipping (SponsorBlock)** — Automatically skips sponsored segments, intros, outros, and self-promotion using community data from [SponsorBlock](https://sponsor.ajay.app/). Press **Green** on your remote to turn it on or off anytime.
- **Built-in Karaoke mode** — Displays synced lyrics (via [LRCLIB](https://lrclib.net)), adjustable lyric timing and size, vocal reduction, and optional microphone monitoring.
- **Audio Only mode (black screen)** — Press **0** on your remote to turn the screen black while music keeps playing — great for listening at night or saving power.
- **Volume Booster** — Gently boosts quiet videos (`100%` / `125%` / `150%` / `200%`) with a soft limiter so voices sound louder without distorting TV speakers.
- **Fast remote controls** — Use **CH+ / CH-** or **Red** to jump forward/backward (`10s` / `30s` / `60s`) without pressing arrow keys repeatedly.
- **Lightweight & TV-friendly** — Written in plain ES5 JavaScript with no heavy background services, designed to run smoothly on older and low-RAM Samsung Tizen 5.0+ TVs.
- **8 languages included** — Full menus in **Indonesia**, **English**, **Melayu**, **Español**, **日本語**, **العربية** (automatic right-to-left layout), **Tiếng Việt**, and **ภาษาไทย**.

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

## Settings Menu (6 Tabs)

- **Blocking** — Ad blocker, SponsorBlock toggle & categories, hide shopping/product QR overlays, hide channel watermark, hide Super Thanks/Gift/Super Chat.
- **Playback** — Lock video quality (`Auto` / `4K` / `1440p` / `1080p` / `720p`), subtitles, autoplay next, playback speed (`0.75×`–`2×`), sleep timer, Audio Only mode, Aggressive buffering, Remote seek step (`CH+`/`RED`), and Volume Booster (`100%`–`200%`).
- **Karaoke** — Karaoke toggle, reload lyrics, timing sync, lyric size, plain-text auto-scroll speed, vocal cut mode & strength, microphone volume & echo.
- **Appearance** — On-screen clock, night screen dimmer, language (8 languages), menu transparency & font size, 5 accent colors, mini progress bar, Cinema mode, fade effects, thumbnail quality, hide end screens, hide comments, and pillarbox video.
- **Shorts** — Show or hide Shorts (keeps video quality sharp even when Shorts are hidden) and view quick Shorts info.
- **System** — Check for updates, performance mode (`Eco` / `Fast`), TV identity (`Cobalt` / `Native Tizen`), memory cleaner, diagnostic log, Buy Me a Coffee QR, and Reset all settings.

## Installation

1. Download the latest `youtube-mod-rust.wgt` from [Releases](https://github.com/arifstia/youtube-mod-rust/releases/latest).
2. The `.wgt` file is **unsigned** on purpose — sign it with your own Samsung certificate using **Apps2Samsung** (recommended) or Tizen Studio / CLI.
3. Install the signed `.wgt` to your Samsung Tizen TV (Tizen 5.0 or newer).

## Build from Source

You only need `bash` and Python 3 (`terser` is optional for smaller minified files):

```bash
bash build.sh        # creates unsigned youtube-mod-rust.wgt
```

Files included in this repo:

| File | Purpose |
| :--- | :--- |
| `tv_user.js` | Main script: ad blocking, SponsorBlock, Karaoke, Volume Booster, remote keys, and settings menu |
| `loader.js` | Starts YouTube TV with the right device identity and injects `tv_user.js` |
| `index.html` | App entry page |
| `config.xml` | Samsung Tizen app manifest |
| `build.sh` / `package.py` | Build scripts that package everything into `youtube-mod-rust.wgt` |
| `settings-menu.png` | Screenshot of the on-TV settings menu |
| `screenshot.png` | Screenshot of YouTube TV running with the mod |

## Project Info

| Item | Value |
| :--- | :--- |
| Version | `2.5.3` |
| Platform | Samsung Tizen TV 5.0+ |
| Language | Pure ES5 JavaScript |
| License | [MIT](LICENSE) |

## Notes & Credits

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

[MIT](LICENSE)
