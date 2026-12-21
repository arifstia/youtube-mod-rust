<div align="center">

<img src="icon.png" alt="YouTube Mod Rust icon" width="128" height="128">

# YouTube Mod Rust

**Ad-free YouTube TV for Samsung Tizen TVs — written in Rust, compiled to WebAssembly, packaged as a `.wgt` widget.**

[![Release](https://img.shields.io/github/v/release/arifstia/youtube-mod-rust?style=for-the-badge&color=e11d48)](https://github.com/arifstia/youtube-mod-rust/releases/latest)
[![License](https://img.shields.io/github/license/arifstia/youtube-mod-rust?style=for-the-badge&color=2563eb)](LICENSE)
[![Rust → WASM](https://img.shields.io/badge/Rust-%E2%86%92%20WASM-dea584?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tizen tv-samsung](https://img.shields.io/badge/Tizen-tv--samsung-1428a0?style=for-the-badge)](config.xml)

[English](README.md) | [Bahasa Indonesia](README.id.md)

![YouTube Mod Rust running YouTube TV, with the digital clock in the top-right corner](screenshot.png)

</div>

## ✨ What you get

- 🚫 **No ads** — player responses are scrubbed of ad slots before YouTube TV can
  play them. The injected script patches `JSON.parse` to strip `adPlacements`,
  `adSlots`, `playerAds`, `adBreakHeartbeatParams` and `paidContentOverlay`.
  Works alongside TizenTube's own **Ad Block** setting (enabled by default).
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
| Version | `1.2.0` |
| Profile | `tv-samsung` (required Tizen 2.4+) |

## ⚙️ How it works

1. `index.html` loads the WASM module (`./pkg/youtube_loader.js`).
2. On start, the Rust code registers listeners: page click, `message`
   (`action === 'exit'`), and a 1500 ms interval that checks whether the child
   window still exposes `tizen` (reloads if it disappeared).
3. Clicking the page opens an `about:blank` popup window named `app`, fetches
   `https://www.youtube.com/tv`, parses the HTML, and appends two scripts to
   `<head>`: the injected script (URL/hash `history.replaceState`, ad-stripping
   `JSON.parse` patch, Exit/Red remote keys, clock + toast) and a
   `type="module"` import of the tizentube user script.
4. The serialized document is written into the popup via
   `document.open()/write()/close()`.
5. Pressing Exit posts `{action: 'exit'}` to the opener, which closes the popup
   and calls `tizen.application.getCurrentApplication().exit()`.

## 🗂️ Project structure

| File | Purpose |
|---|---|
| `src/lib.rs` | Crate entry point |
| `src/loader.rs` | Loader logic (fetch/parse/inject script/write to window) |
| `src/scripts.rs` | Injected script text (no-ads patch, clock, keys) + unit tests |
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

- Runtime behaviour depends on `youtube.com/tv` and the jsdelivr CDN
  (`@foxreis/tizentube`). YouTube content is whatever the YouTube servers serve.
- Tizen API calls are made through JS interop from WASM (web-sys/js-sys).
- This project is not affiliated with Google/YouTube/Samsung.

## 🙏 Credits

- [TizenTube](https://github.com/reisxd/TizenTube) (`@foxreis/tizentube`) — the
  TV user script that makes YouTube TV usable on Tizen, including its Ad Block
  and SponsorBlock support.
- [wasm-bindgen](https://github.com/rustwasm/wasm-bindgen) and `web-sys`/`js-sys`
  for the Rust ↔ JS bridge.

## 📄 License

[MIT](LICENSE)
