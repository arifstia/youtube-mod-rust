# YouTube Mod Rust (Tizen TV)

**English** | [Bahasa Indonesia](README.id.md)

A YouTube TV loader for Samsung Tizen TVs, rewritten in Rust, compiled to
WebAssembly, and packaged as a Tizen `.wgt` widget.

This project is a “loader/wrapper”: the app opens `https://www.youtube.com/tv`
and injects a Tizen script (remote Exit button) plus the
`@foxreis/tizentube` module (jsdelivr) — it is not an official YouTube client.

![YouTube Mod Rust running YouTube TV, with the digital clock in the top-right corner](screenshot.png)

## Features

- Rust → WASM loader (`wasm-bindgen`, `web` target) inside a Tizen `.wgt` package.
- **No ads** — the injected script patches `JSON.parse` to strip ad slots
  (`adPlacements`, `adSlots`, `playerAds`, `adBreakHeartbeatParams`,
  `paidContentOverlay`) from player responses. Works alongside TizenTube's own
  **Ad Block** setting (enabled by default).
- The remote **Exit** button closes the app properly (`tizen.application`).
- Small digital clock in the top-right corner (HH:MM, device local time).
  - Toggle **ON/OFF** with the **Red** button (ColorF0Red) on the remote.
  - State is stored in `localStorage` (`ytmod_clock_enabled`).
- App icon: `icon.png` (512×512).

## Package identity (`config.xml`)

- Name: `YouTube Mod Rust`
- Widget id: `https://github.com/arifstia/youtube-mod-rust`
- Application id: `AyYTRust01.YouTubeModRust` (package `AyYTRust01`)
- Version: `1.2.0`
- Profile: `tv-samsung` (required Tizen 2.4+)

## How it works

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

## Structure

| File | Purpose |
|---|---|
| `src/lib.rs` | Crate entry point |
| `src/loader.rs` | Loader logic (fetch/parse/inject script/write to window) |
| `src/scripts.rs` | Injected script text + unit tests |
| `index.html` | WASM loader glue (`./pkg/youtube_loader.js`) |
| `config.xml` | Tizen widget manifest |
| `icon.png` | App icon |
| `screenshot.png` | Screenshot of the loader running YouTube TV + clock |
| `build.sh` | Build WASM, then package the `.wgt` |
| `package.py` | Zip the `dist/` folder into a `.wgt` |

## Build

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

## Install (Samsung TV)

The generated `.wgt` is **unsigned**. To install it on a TV, use the path that
fits your device (e.g. Tizen Homebrew / the Upload tab), as with unsigned `.wgt`
packages in general. For official or other distribution channels, signing with a
Samsung certificate via Tizen Studio/CLI may be required.

A prebuilt widget is attached to the
[latest release](https://github.com/arifstia/youtube-mod-rust/releases).

## Notes

- Runtime behaviour depends on `youtube.com/tv` and the jsdelivr CDN
  (`@foxreis/tizentube`). YouTube content is whatever the YouTube servers serve.
- Tizen API calls are made through JS interop from WASM (web-sys/js-sys).
- This project is not affiliated with Google/YouTube/Samsung.

## License

[MIT](LICENSE)
