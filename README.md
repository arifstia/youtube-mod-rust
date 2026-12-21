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

![YouTube Mod Rust running YouTube TV, with the digital clock in the top-right corner](screenshot.png)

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
- 🧩 **Own TV user script** — no external CDN or third-party script: everything
  lives in `src/tv_user.js` and is embedded into the WASM at compile time.
- ⏻ **Working Exit button** — the remote's **Exit** key closes the app properly
  via `tizen.application.getCurrentApplication().exit()` instead of leaving a
  zombie window behind.
- 🕒 **Digital clock** — small HH:MM clock in the top-right corner (device local
  time). Press the **Red** button on the remote to toggle it ON/OFF; the state
  is remembered in `localStorage` (`ytmod_clock_enabled`).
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
| **Blue** | Reload YouTube TV with a fresh injection |

## 🚀 Quick start

1. Grab `youtube-mod-rust.wgt` from the
   [latest release](https://github.com/arifstia/youtube-mod-rust/releases/latest).
2. Install it on your TV the way you install unsigned `.wgt` widgets (e.g.
   Tizen Homebrew / the Upload tab). The package itself is **unsigned** — for
   official distribution channels it needs a Samsung certificate via Tizen
   Studio/CLI.
3. Launch **YouTube Mod Rust**, pick **Other options → Watch as guest** (or sign
   in), and enjoy ad-free YouTube TV.
4. Press **Red** to toggle the clock, **Exit** to quit.

## 📦 Package identity (`config.xml`)

| Field | Value |
|---|---|
| Name | `YouTube Mod Rust` |
| Widget id | `https://github.com/arifstia/youtube-mod-rust` |
| Application id | `AyYTRust01.YouTubeModRust` |
| Package | `AyYTRust01` |
| Version | `2.0.0` |
| Profile | `tv-samsung` (required Tizen 2.4+) |

## 👤 About this project

**YouTube Mod Rust is my own original project.** The Rust loader (`src/loader.rs`,
`src/scripts.rs`), the injected ad-block and clock script, the TV user script
(`src/tv_user.js` — SponsorBlock, ad-request blocking, remote shortcuts), the
Tizen manifest, and the build/package scripts were all written for this
repository by [arifstia](https://github.com/arifstia).

- **Not a fork** of any other project, and not a wrapper around someone else's
  script.
- **No third-party script is loaded at runtime** — the whole mod (loader +
  TV user script) ships inside the WASM and the `.wgt`.
- The only external services it talks to are YouTube (`youtube.com/tv`) and the
  public SponsorBlock API (`sponsor.ajay.app`) for crowd-sourced skip segments.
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
   ad-request blocking, Green/Blue shortcuts).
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
| `src/tv_user.js` | TV user script: SponsorBlock, ad-request blocking, key shortcuts |
| `index.html` | WASM loader glue (`./pkg/youtube_loader.js`) |
| `config.xml` | Tizen widget manifest |
| `icon.png` | App icon (512×512) |
| `screenshot.png` | Screenshot of the loader running YouTube TV + clock |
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

- Runtime behaviour depends on `youtube.com/tv` and the SponsorBlock API
  (`sponsor.ajay.app`). YouTube content is whatever the YouTube servers serve.
- Tizen API calls are made through JS interop from WASM (web-sys/js-sys).
- This project is not affiliated with Google/YouTube/Samsung.

## 🙏 Acknowledgements

Only third-party services and libraries this project builds on:

- [SponsorBlock](https://sponsor.ajay.app/) — the public API and
  community-contributed segment data used for skipping.
- [wasm-bindgen](https://github.com/rustwasm/wasm-bindgen) with `web-sys`/`js-sys`
  — the Rust ↔ JS bridge.
- [Rust](https://www.rust-lang.org/) and the WebAssembly toolchain.

## 📄 License

[MIT](LICENSE)
