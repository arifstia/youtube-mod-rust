# Changelog

All notable changes to this project are listed here in simple, easy-to-understand English.

## [2.5.7] - 2026-12-30

### Added
- **New experimental `Cobalt 27 (Exp)` TV identity preset**. It is the 4th option in the cycle (`Cobalt` → `Samsung Cobalt 25` → `Cobalt 27 (Exp)` → `Native Tizen`). It uses the `Cobalt/27.lts.30.1041523-gold` user agent, `Starboard/18`, and the Samsung `KANTSU2E` / `UA50UE100FKXXD` / `2103.1` profile.
- **Automatic Tizen version detection**. `detectTizenVer()` in `loader.js` reads `tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version')`. It then changes the `Tizen X.Y` part of the mocked user agent to match the real TV.
- **Free / Non-Commercial license**. The project now uses **CC BY-NC 4.0**. A **FREE / not for sale** notice (`GRATIS • Dilarang diperjualbelikan`) was added to `index.html` with a link to `github.com/arifstia/youtube-mod-rust`.
- **Complete 8-language translations**. Added `uaCobalt27` to all 8 languages.

### Security
- **SHA-256 integrity check**. Added pure-ES5 `verifyIntegrity()` in `loader.js`. It checks the injected `tv_user.js` before the app starts.

### Fixed
- **Google QR login**. The app no longer blocks `ytlr-qr-code-renderer` / `qrCodeRenderer`. The Google login QR now shows up and can be scanned on the TV. Ad QR panels are still blocked (`ytlr-ad-qr-code-renderer` / `adQrCodeRenderer` stay hidden).

## [2.5.6] - 2026-12-30

This release focuses on **Cobalt / Samsung Cobalt 25** support, cleanup, and speed. It fixes leftover Shorts sidebar gaps and feed shelves. It also removes **Shopping**, **Super Thanks / Gift**, and **Comments** directly from the JSON data (using verified live Samsung TV data). It adds light performance controls, a built-in Changelog viewer, an optional developer inspector, and a cleaner **About** tab.

### Added
- **Lighter animations (`Performance mode`)** *(System tab)*. Turns off heavy transitions, animations, and shadows with **scoped selectors** (`.m-shell`, `.mcard`, `.mtab`, `.msw`, `.mknob`, `.m-notch-txt`, `ytlr-tile-renderer`, `ytlr-guide-entry-renderer`, `ytlr-shelf-renderer`) instead of a global `*` rule. This keeps navigation fast on low-RAM TVs and older Tizen versions.
  - When **Lighter animations** is on, **`by: ar_sep v2.5.6`** is centered inside the Dynamic Island pill automatically.
- **Built-in Changelog viewer** *(About tab)*. A small bilingual (**ID / EN**) popup shows recent release notes on the TV screen. Close it with `Close`, an outside click, **OK**, **Back**, or **Esc**.
- **Active element inspector (`Debug mini`)** *(System tab)*. An optional floating green overlay. It uses no CPU when off. It shows the focused element (`tag`, `aria-label`, `class`) and the last 8 matched JSON key paths (`shopping`, `belanja`, `storefront`, `super thanks`, `comment`, `timelyActionRenderer`). It never shows account or token data.
- **Full 8-language translations**. Added `liteAnim`, `liteAnimSub`, `devInspect`, `devInspectSub`, `changelog`, and `changelogSub` to all 8 languages.

### Fixed
- **Shorts OFF on Cobalt & Samsung Cobalt 25**. Fixed the empty sidebar gap that still took focus between **Home** (`Beranda`) and **Library** (`Koleksi`). Also fixed the Home feed **Shorts** shelf that stayed visible.
  - `stripShortsAndAds()` now walks through `guideRenderer`, `guideSectionRenderer`, `guideCollapsibleSectionEntryRenderer`, `pivotBarRenderer`, `browseResponse`, `response`, and the arrays `guideEntries` / `guideItems` / `pivotBarItems`. Depth was raised from `7` to `10`.
  - `isShortsObject()` now catches `shelfRenderer` (`TVHTML5_SHELF_RENDERER_TYPE_SHORTS`, Shorts headers/icons/endpoints, `reelWatchEndpoint` / `TILE_CONTENT_TYPE_SHORTS` tile shelves), `richSectionRenderer`, and Cobalt 25/26 guide/pivot entries.
  - Stronger CSS fallback now uses `visibility:hidden`, `pointer-events:none`, `max-height:0`, `aria-hidden="true"`, and `tabindex="-1"`. Everything is restored cleanly when Shorts is turned back ON.
- **Hide Shopping / Products & Super Thanks / Gift**. Both the icons and the still-focusable text labels (`Belanja`, `Super Thanks`) are now removed from the JSON data before YouTube TV builds its focus map.
  - Fixed real Cobalt 25/26 data parsing from a live Samsung TV capture. `showEngagementPanelEndpoint.identifier` is an object `{ surface, tag }` (for example `tag: "shopping_panel_for_entry_point_9"`), not a string.
  - Added a linear $O(N)$ `stripShopSuperDeep()` pass. It removes `timelyActionRenderer` (`TIMELY_ACTION_TYPE_SHOPPING` and Super Thanks/Gift/PDG variants), `FEstorefront` store tiles, and matching `engagementPanels` entries.
  - `collectBtnMeta()` now matches labels field by field (`labels` array) with strict guards. Normal videos and comments that mention *"belanja"*, *"hadiah"*, or *"gift"* are never hidden.
- **Hide Comments**. Added `isCommentObject()` and JSON removal (`COMMENT` icons, `engagement-panel-comments` / `identifier.tag`, `commentsEntryPointHeaderRenderer`, `commentThreadRenderer`, `Comments` / `Komentar` buttons). Also added stronger CSS fallbacks.

### Improved
- **Reorganized `About` (`Tentang`) tab**. The 3 action rows (**Check for Updates**, **Changelog**, **Buy Me a Coffee**) are grouped at the top. The 3 read-only info rows (**YouTube Mod Rust**, **TV Identity**, **YouTube Client**) are in one rounded card block at the bottom.
- **Updated `settings-menu.png`**. The refreshed menu screenshot is now included in the source package.

## [2.5.5] - 2026-12-29

This is a polish, reliability, and usability update. It fixes **Native Tizen** user-agent restore, adds the **Samsung Cobalt 25** preset, removes the **"Are you still watching?"** pause prompt, and moves the mod menu to a clean **10-tab** layout with **About** and **Bug Report & Ideas**. It also makes **`Solid`** mode lighter on Tizen TVs.

### Added
- **New `Bug Report & Ideas` tab (10th main menu tile)**. Opens a simple remote-friendly **3-button QR popup** (`QR GitHub`, `Telegram`, `Close`). It is pre-filled with the mod version (`v2.5.5`), YouTube client/version, active TV Identity, Tizen version, region, and recent logs.
  - **`QR GitHub`**: opens a pre-filled new issue at `github.com/arifstia/youtube-mod-rust/issues/new`.
  - **`Telegram`**: opens `https://t.me/Bian_Sep` with the report details pre-filled.
  - It waits for **OK** before showing a QR. It clears the old QR when focus moves between buttons, so you never scan the wrong one. It supports full D-pad and **Back/Esc** navigation.
- **New `About` tab**. Shows version info (`v2.5.5`), **Check for Updates**, active **TV Identity**, **YouTube Client** info, and the **Buy Me a Coffee** QR in one place.
- **Added `Samsung Cobalt 25` TV Identity**. The cycle is now `Cobalt` → `Samsung Cobalt 25` → `Native Tizen`. It uses the official Samsung Store 2025 TV profile (`Samsung/UA50UE100FKXXD/KANTSU2E/2025`, `Cobalt/25.lts.60.1035053-gold`) in all 8 languages.
- **Refreshed `index.html` splash screen**. Default text is now English (`Loading YouTube...`). Added `preconnect`/`dns-prefetch` to `youtube.com`, a light CSS red loading bar, and `v2.5.5 • OK: Retry • Back: Exit`.
- **Safe official Samsung TV metadata in `config.xml`**. Added `use.accelerator=true`, `disable.webgl=true`, `compiled_cache_policy`, `app_support_continue_watching=true`, and `touch.device.support=enable`. Also updated the description for **v2.5.5**.

### Fixed
- **Native Tizen User-Agent restore (`loader.js`)**. The app saves the TV's real `navigator.userAgent` (`ytmod_native_ua`) whenever it is not spoofed with `Cobalt/`, `SOV38`, `Sony_ATV_sdm845`, or `KANTSU2E`. It restores it (or clears it to `''`) when you switch back to **Native Tizen**.
- **Remote-control watchdog after account switch (`loader.js` & `tv_user.js`)**. Tracks `window.__ytmodAlive`. If YouTube TV reloads on the same origin inside the popup, the app safely injects `tv_user.js` again and restores `appWin.focus()`. Cross-origin Google sign-in pages are not interrupted.
- **Full ES5 compatibility kept**. Safe `try/catch` and `1500ms` timeout guards keep Samsung Tizen 5.0–6.5 TVs fully supported.

### Improved
- **Reorganized submenu items**. **Volume Booster** moved from **Playback** to **Audio DSP**. **Pillarbox** moved from **Playback** to **Appearance**. **Check for Updates** and **Buy Me a Coffee** moved from **System** to **About**.
- **Lighter `Solid` transparency mode**. Removed `backdrop-filter: blur()` from base `.m-shell` and **`Solid`** mode (`rgba(..., 0.90)` with no blur). Blur is now only in **`Glass`** mode. This makes menu navigation smoother on TVs.
- **Complete 8-language translations**. Added `tabAbout`, `tabBug`, `uaSamsung`, `bugReport`, and `bugReportSub` to all 8 languages (`220/220` keys checked, none missing).
- **Removed the "Are you still watching?" pause prompt**. The app now removes `youThereRenderer`, `youThereData`, `messages` idle-pause entries, `playabilityStatus.youThere`, and `youThere` popups in both `JSON.parse` and `fetch().json()`. It adds no extra DOM polling or observers.

## [2.5.4] - 2026-12-28

This is a big UI redesign, audio upgrade, and reliability release built on **v2.5.3**. It brings a cleaner 8-tab phone-frame menu, full soundbar-style Audio DSP, smart light-mode auto-detect for Tizen < 7, and a smaller minified `.wgt` package.

### Added
- **Phone-frame mod menu redesign (8 tabs)**. A vertically centered floating frame (`460px × 76vh`, max `86vh`). Modern inline SVG icons sit at the top inside gradient rounded-square tiles, replacing the old emoji icons.
- **Dynamic Island credit**. A small `156px` Dynamic Island pill at the top shows `by: ar_sep v2.5.4` with a smooth right-to-left marquee.
- **5 selectable menu themes**. Choose **Midnight**, **Ocean**, **Purple**, **Crimson**, or **Emerald** in **Appearance**.
- **New `Recycle Bin` tab**. A home for maintenance actions: **Diagnostic Log**, **Clear Diagnostic Log**, and **Clean Memory Now**.
- **Full Audio DSP (`Audio DSP` tab)**. Soundbar-style audio processing with:
  - **Soundbar Presets**: `Off`, `Music`, `Movie`, `Dialog`, `Night`, and `Custom`.
  - **5-Band Equalizer**: `60 Hz`, `250 Hz`, `1 kHz`, `4 kHz`, and `12 kHz` bands from `-9 dB` to `+9 dB`.
  - **Cinema Dialog Mode** and **Bass Boost** (`0` / `+3` / `+6` / `+9 dB`).
  - **Real-Time Compressor**: `Off`, `Soft`, and `Night` presets to control loud peaks.
  - **Reset Audio DSP** action, plus a smoother **10-step Vocal Cut** (`10%`–`100%`) in **Karaoke**.
- **Auto Light Mode on Tizen < 7**. Lightweight mode turns on automatically on first install on Samsung Tizen 6 and older TVs.
- **English default on first install**. New installs and **Reset** now default to English (`en`) in both the mod menu and launcher screen.
- **Categorized submenus**. All menu items are grouped cleanly across **Blocking**, **Playback**, **Karaoke**, **Appearance**, **Audio DSP**, **Shorts**, **System**, and **Recycle Bin**.

### Improved
- **Removed heavy decorations**. The heavy SVG planet wallpaper and the home-screen speed bar (`1×`) were removed for faster drawing and a cleaner layout.
- **Smaller release bundle**. `loader.js` and `tv_user.js` are minified with `terser` (`--ecma 5 --compress --mangle`). The unsigned `.wgt` package is now about `60.9 KB`, while the source repo stays readable.

### Fixed
- **Menu transparency modes (`Glass` / `Solid` / `Opaque`)**. Fixed CSS specificity (`#ytmod-tv-menu#ytmod-tv-menu .m-shell`) so switching transparency now changes the menu background. Tuned opacity/blur for readability over bright video: `Glass` `0.68` + `blur(12px)`, `Solid` `0.86` + `blur(8px)`, `Opaque` `0.96` + `text-shadow`.
- **Audio DSP cleanup on Reset**. `resetSettings()` now calls `disconnectDspNodes()`, so audio nodes disconnect cleanly.
- **Shorts diagnostic localization**. Translated the 4 Shorts diagnostic labels for Indonesian (`id`) and English (`en`).
- **TV Identity (`Cobalt` / `Native Tizen`) now stays saved after restart**. It syncs YouTube storage and widget storage through `postMessage` when changed, on startup, and on **Reset**.
- **Loading-screen language sync**. The launcher screen now follows the language chosen in the mod menu (`setLang` synced with `setUaMode`).
- **Kept full v2.5.3 subtitle loading**. `loadModule('captions')` and `createSubtitlesModuleIfNeeded` are still intact. Subtitles turn on reliably even when the caption module has not loaded yet.

## [2.5.3] - 2026-12-27

A small update to make video sharper and give 4K/HDR Samsung TV owners full control over picture quality.

### Added
- **`4K (2160p)` and `1440p` quality options**. In the **Playback** tab, you can now lock video quality to `Auto`, `4K (2160p)`, `1440p`, `1080p`, or `720p`.
- **TV Identity switch (`Cobalt` / `Native Tizen`)**. New option in the **System** tab. If videos look soft or low resolution on a 4K/HDR Samsung TV, switch to **Native Tizen** and reopen the app to use your TV's built-in identity.
- **Complete 8-language translations**. Added the new TV Identity labels to all 8 supported languages (`188/188` menu items each, none missing).

### Improved
- **Stronger video quality lock**. The app calls both `setPlaybackQualityRange` and `setPlaybackQuality`. If your chosen quality is missing, it picks the highest available resolution. If YouTube drops quality mid-video, it locks it again.

## [2.5.2] - 2026-12-27

A big update for everyday viewing comfort, stronger ad blocking, more languages, and smoother performance on Samsung Tizen TVs.

### Added
- **Volume Booster (100% / 125% / 150% / 200%)**. Boosts quiet videos from the **Playback** tab with a gentle built-in limiter. Voices sound louder without distorting TV speakers. It uses no extra resources at `100%`.
- **Quick remote skip (`CH+` / `CH-` / Red)**. Jump forward or backward by `10`, `30`, or `60` seconds without pressing left/right many times. Set the step size in the **Playback** tab.
- **Aggressive Buffering**. Optional toggle in the **Playback** tab. It asks the TV to load video data further ahead for smoother playback and fewer pauses.
- **Cleaner viewing (Appearance tab)**:
  - **Hide end screens**: removes suggestion cards and autoplay overlays at the end of a video.
  - **Hide comments**: hides the comment panel and button.
  - **Pillarbox video**: keeps the original video shape with black bars instead of cropping the edges.
- **2 new languages (8 total)**. Added **Tiếng Việt** (`vi`) and **ภาษาไทย** (`th`). Full translations (`183/183` menu items each) now cover Indonesian, English, Malay, Spanish, Japanese, Arabic (auto right-to-left), Vietnamese, and Thai.

### Improved
- **Blocks Shopping & QR product ads**. Removes the purple QR product panels beside regular videos and Shorts, along with normal video ads.
- **Keeps video quality sharp**. Updated the TV player identity so hiding Shorts no longer lowers video resolution.
- **Faster and lighter**. Ad cleanup now works directly on page data instead of copying it again and again. Home and video pages load faster on low-end TVs.

### Fixed
- **Fixed `CH+`, `CH-`, and `0` buttons on TV remotes**. These keys are now registered with Samsung Tizen, so quick skip (`CH+`/`CH-`) and **Audio Only mode** (`0`) respond when pressed.
- **Safer Volume Booster reset and errors**. **Reset** now returns Volume Booster to `100%` right away. The TV shows a clear message if a video blocks audio processing.
- **More reliable playback commands**. Commands to the player retry automatically if they fail while a video is still loading. The ad cleaner no longer wraps itself twice.

## [2.5.1] - 2026-12-25

### Added
- **Audio Only / full black screen mode** (**Playback** tab and `0` key). Shows a solid black overlay while audio keeps playing. Press `0`, `OK`, `Back`, or click the screen to turn it back on.
- **Mini progress bar + SponsorBlock segment markers** (**Appearance** tab). A thin `2px` line at the bottom edge of the screen with a colored dot for each SponsorBlock segment.
- **Cinema mode (*Clean Watch*)** (**Appearance** tab). Hides the title overlay, info cards, end screen, and live chat while watching.
- **Menu accent color themes** (**Appearance** tab). Choose **Red**, **White**, **Blue**, **Green**, or **Amber** for the active tab indicator, toggle buttons, and mini progress bar.
- **More languages in I18N**. Now supports **Indonesia**, **English**, **Malay (`ms`)**, **Español (`es`)**, **日本語 (`ja`)**, and **العربية (`ar`, auto RTL)**, with safe fallback to EN/ID.
- **Automatic SponsorBlock cache limit** (`SB_CACHE_MAX = 40`). Prevents memory growth on low-RAM Samsung Tizen 5.0 TVs.
- **Plain lyrics auto-scroll speed** (**Karaoke** tab). Choose **Slow (0.75×)**, **Normal (1×)**, or **Fast (1.35×)** for LRCLIB lyrics without timestamps.
- **Hide channel watermark** (**Blocking** tab). Hides the small logo / subscribe button in the video corner.
- **`Buy Me a Coffee` menu (System tab)**. Shows a QR popup loaded lazily from GitHub Raw, so it adds no RAM load or `.wgt` size. Close it with `OK`, `Back`, `Esc`, or a click.
- **Performance mode** (**System** tab). Choose **Power Saver** (background check interval 1.5× slower) or **Responsive** (standard interval).
- **Hide Super Thanks / Gift / Super Chat buttons** (**Blocking** tab). Cleans donation buttons from the watch screen (on by default).

### Fixed
- **Karaoke auto-next failed to find lyrics**. Added a short wait when the new video's `author`/`duration` is not ready, plus one auto-retry before marking the state `'empty'`. Search logic and lyric timing are unchanged.
- **Remote navigation for the bottom tab bar**. Fixed `Up`/`Down` for the one-row 6-tab bar at the bottom. `Up` goes to the settings list above, `Left`/`Right` changes tabs, and `Down` from the last list row goes to the tab bar.
- **Subtitles could not be turned on**. `subtitlesOn()` now checks both `isSubtitlesOn()` and `getOption('captions', 'track')`. `toggleSubtitles()` calls `loadModule('captions')`, picks the best track (`pickBestCaptionTrack()`, active language → English → first track), sets it with `setOption('captions', 'track', pick)` + `reload`, updates the switch right away (`renderMenu()`), and shows a toast if the video has no subtitles.

### Improved
- **Redesigned the mod menu panel**. A minimal dark translucent floating right panel. It has a short header (`YouTube MOD ●` + `v2.5.1` badge + `×` close button), rounded setting cards with pill switches and value chips, 6 horizontal icon tabs at the bottom (`Block`, `Play`, `Karaoke`, `Look`, `Shorts`, `System`), the credit `by:ar_sep · v2.5.1`, and a thin gesture bar.
- **Light on Tizen 5.0 TVs**. Removed heavy decorative widgets (clock status bar, SVG gauge, quick toggle pill, and dock). Removed `innerHTML` in `renderMenu()`. Kept `Solid` as the default mode without backdrop blur.
- **All background modes stay translucent**: `Glass` (`rgba(18,22,32,0.62)` + `blur(6px)`), default `Solid` (`rgba(18,22,32,0.78)`), and `Gelap Pekat` (`rgba(16,20,28,0.90)`).
- **Removed the `Open Shorts (Test)` menu** from the **Shorts** tab to keep the list short.
- **Tidied the 6 menu tabs**. Removed duplicate rows `Close` (Appearance) and `shortsAdBlock` (Shorts). Merged the SponsorBlock segment count into the `SponsorBlock` subtitle (Blocking). Shortened `shortsDiag`. Moved `Reset` to the **System** tab. Fixed the **Karaoke** tab order. Moved the `Diagnostic Log` / `memCleanRunSub` text into the `STR` dictionary.

## [2.5.0] - 2026-12-25

### Added
- **Menu navigation improvements (6 UX fixes)**:
  - Two-step confirm for **Reset** (`Press OK again within 5 seconds`). The `Right` button no longer resets by accident.
  - Pressing `Up` from the first list row returns focus to the tab bar above.
  - The **SponsorBlock categories** submenu now shows a title breadcrumb (`‹ SponsorBlock Categories`) and a `‹ Back` row at the top.
  - The menu remembers the last tab and row position during the session.
  - Click/pointer support on tabs, breadcrumb, and every option row.
  - An item position indicator (`1/9`) in the header and quick `Ch+ / Ch-` (`Page Up / Page Down`) jump by 4 rows.
  - Clicking outside the panel (transparent area) closes the menu automatically. Added a gentle `:hover` effect for air mouse / touchpad.
  - Global shortcuts (`Green`, `Blue`, `Rewind`) are isolated with `!menuOpen()` so they do not fire while the mod menu is open.
  - `Glass` blur is lighter (`12px` → `8px`) for smoother use on Tizen 5.0/5.5 TVs.
- **Appearance tab: menu text size (`Small` / `Medium` / `Large`)**. Saved in `localStorage` (`ytmod_menu_text_size`, default `Medium`). Panel width adjusts automatically to stay balanced on the TV.
- **Bigger hint text and nicer typography**. The hint row (`Arrows: pick tab/option • OK: open/change • Back: back`) is larger, centered, and framed in a soft pill so it is easy to read from across the room.

### Fixed
- **SponsorBlock loop on music videos (start and end of song)**:
  - Added per-video skipped segment tracking (`skippedSegments`), a 1.2-second cooldown (`skipCooldownUntil`), and checks for `v.seeking` / `v.ended` / `v.readyState`. This stops repeated skips while the TV is buffering or jumps back to an earlier keyframe.
  - Merged overlapping or nearby segments into one jump so they do not trigger chained skips.
  - Kept end-of-video segments (`outro` / `music_offtopic`) from jumping past `v.duration` (clamped to `duration - 0.25`). The video now ends normally and does not loop back to the start.
  - Validated API segments (ignore invalid ones, ones 0.25 seconds or shorter, or ones that start at the very end). Segment state resets on video change, segment reload, or settings reset.
  - Fixed a variable shadowing bug in `skipTick()` (`var t = v.currentTime` overwrote the translation function `t()`). This caused `TypeError: t is not a function` when a skip toast appeared.

### Improved
- **Redesigned mod menu into a modern, minimal right panel**. A compact translucent drawer on the right side (`~33%` screen width) keeps the video visible. Tabs are laid out in a neat 3×2 grid, with thin hairline dividers, a slide-in-from-right animation, and a YouTube red accent (`#ff2e2e`) for the active tab and toggle switches.
- **Cleaner, lighter header**. Removed 3D orbit effects, particles, neon underline, and stacked `drop-shadow` (`yt3d-*`). A simple horizontal brand badge replaces them, making navigation much faster on Samsung Tizen 5.0+.
- **Flat setting rows**. Rows have no heavy boxes, using thin dividers, small value pills, and a thin scrollbar. `Glass`, `Solid`, and `Gelap Pekat` background modes and fade effects are still supported.

## [2.4.9] - 2026-12-23

### Improved
- **Lighter thumbnail observer**. Removed global `style` attribute watching and `querySelectorAll('*')`. It now only handles new nodes (`addedNodes`) and `src` changes on `<img>`. The safety interval is now 8 seconds (was 2.5 seconds).
- **Less forced reflow and fewer ad/Shorts checks**. Explicit ad slots are hidden with pure CSS. `hideBrowseAdTiles` is throttled to 2 seconds with a text cache. `hasVisibleSponsoredBadge` stops at 250 nodes. `collapseShortsSidebarGap` uses a status cache. `shortsTick` interval is now 800ms, and the digital clock updates every 15 seconds.
- **Lighter default menu look**. The default menu transparency mode is now **`Solid`** (no `backdrop-filter: blur(14px)`). In non-`Glass` modes or when fade effects are off, `.yt3d-*` animations, orbit, particles, and stacked `drop-shadow` are turned off with CSS.
- **Low-spec TV profile (`app-quality-root`) stays on by default**. Old and entry-level TVs stay light. You can still override it manually with `localStorage.setItem('ytmod_force_hq_ui', '1')`.
- **One `JSON.parse` wrapper**. Combined the two monkey-patch layers into one wrapper with an early return for non-object values.
- **Auto minify in `build.sh`**. Added ES5 minification with `terser` for `loader.js` and `tv_user.js` (or a plain copy fallback if `terser` is missing). `.wgt` content size dropped from about 174 KB to about 92 KB (about 33 KB compressed).

### Fixed
- **Digital Clock toggle in the mod menu**. Connected `setClockEnabled()` directly to `renderClock()` through `syncClockFn`. Unified the red button logic (`keyCode 403`) so changes show right away from the menu or remote.

## [2.4.8] - 2026-12-23

### Added
- **Appearance tab — Mod menu transparency**: choose `Glass`, `Solid`, or `Gelap Pekat`.
- **Appearance tab — Smooth fade-in / fade-out effect** for the mod menu and toasts.
- **Blocking tab — Hide Shopping / Products in videos**: filters shopping overlays and cards in both JSON and DOM.
- **System tab — Check for updates from GitHub Releases**: checks the latest version at `arifstia/youtube-mod-rust`.
- **System tab — Memory Saver mode (auto-clean DOM cache)**: periodically removes hidden ad nodes and caps internal cache size.

## [2.4.7] - 2026-12-23

### Fixed
- **Stronger Home/Browse ad blocking (`Bersponsor • ...`, `Press and hold for ad options`)**:
  - `stripShortsAndAds` now walks through `tvBrowseRenderer`, `tvSurfaceContentRenderer`, `horizontalListRenderer`, `gridRenderer`, `itemSectionRenderer`, `tiles`, and `continuationItems` to greater depth. Home ad cards are removed from the JSON response before drawing.
  - `isAdObject` now recognizes more YouTube TV ad renderers (`adPlacementRenderer`, `promotedVideoRenderer`, `displayAdRenderer`, `brandVideoSingletonRenderer`, `TILE_CONTENT_TYPE_AD`) and text/URLs (`Bersponsor`, `Sponsored`, `Press and hold for ad options`, `aboutThisAd`, `yt.be/qr/`).
  - `hideBrowseAdTiles` now scans `ytlr-tile-renderer` cards directly (it no longer stops at 800 hidden elements). It recognizes both the bullet `•` (`\u2022`) and middle dot `·` (`\u00b7`).

## [2.4.6] - 2026-12-22

### Improved
- **Moved to a pure-ES5 loader (Tizen 5.0+ to 10.0 support)**. It no longer needs Rust/WASM. It is lighter, loads faster, and works on older Samsung TVs (Tizen 5.0+).
- **YouTube Shorts support via Cobalt 26 User-Agent**. Shorts show up on Tizen 10.0 / Chromium 130 TVs.
- **Auto-reload when toggling Shorts**. Turning **Show Shorts** on or off closes the menu, shows a bilingual toast, and reloads the app automatically. This keeps the sidebar clean with no gaps or overlapping icons.
- **Blue button (reload) fix**. Prevents hangs on the `"Loading YouTube..."` screen and crash loops.
- **Bilingual Karaoke toast and status (ID/EN)** that follow the menu language.
- **Stricter Karaoke lyric matching**. Stops wrong lyrics that do not match the song title.
- **No Shorts auto-scroll feature** (removed on request).
- **Same app ID**: `AyYTRust01.YouTubeModRust` (`package="AyYTRust01"`). It installs over older versions without creating two apps on the TV.
- **New app icon** (`icon.png`).

## [2.4.5] - 2026-12-22

### Added
- 3D settings header. The sidebar title now shows "YouTube / Mod Settings" with orbiting rings, floating particles, and a glowing underline.
- Vocal cut modes: Balanced (250 Hz - 4.2 kHz), Aggressive (175 Hz - 5.8 kHz, default), and Total (L-R, sub-bass below 120 Hz kept). They use cascaded 24 dB/oct filters, makeup gain, and a safety limiter.
- "Reload lyrics" action in the Karaoke tab.

### Fixed
- Lyrics loading now tracks state. It times out after 9 seconds and retries automatically (4 s / 8 s / 15 s / 25 s). It stops on video change, ignores stale video titles, and skips empty LRC lines.
- Vocal removal now reports AudioContext/CORS errors instead of failing silently. It resumes a suspended AudioContext and checks the video element every second.
- Default vocal strength is now 100%.

## [2.4.4] - 2026-12-22

### Added
- Thumbnail quality setting (360p / 720p / 1080p, default 1080p). It upgrades ytimg thumbnails, including srcset, CSS background tiles, recycled elements, and shadow DOM. It falls back automatically when a size is missing.
- Polished settings UI: glass panel, pill values, danger/info row styles, and transitions.

### Fixed
- Removed a duplicate legacy menu stylesheet that overrode the new design. Restored the watch-overlay and karaoke CSS.

## [2.4.0] - 2026-12-22

### Added
- Ad-blocking toggle, screen dim level, lyrics font size, microphone echo, and vocal-removal strength in the settings menu.
- Skip undo with the Rewind key. It restores the position for 8 seconds after a skip.
- Plain lyrics fallback when there are no synced lyrics, spread across the video duration.
- Loading and error status on the loader screen, plus a version label in the settings sidebar.

### Fixed
- Better lyric matching: cleaner titles and author names, several query variants, and channel-name dedupe.

## [2.3.10] - 2026-12-22

### Improved
- Minimum Tizen version is now 6.5 (Chromium 80). The app is an ES module with WebAssembly, and the wasm-bindgen glue uses optional chaining. The manifest previously still said 2.4.

## [2.3.9] - 2026-12-21

### Fixed
- Vocal removal now uses a frequency-selective Mid/Side filter. It keeps bass and highs and cancels only the center vocal band. It disconnects its audio nodes cleanly when toggled.

## [2.3.8] - 2026-12-21

### Improved
- New Karaoke tab. Karaoke mode, lyrics sync, vocal removal, microphone, and microphone volume are grouped there.

## [2.3.7] - 2026-12-21

### Improved
- The settings list now uses a custom transform-based scroller with its own scrollbar instead of native scrolling. The last row stays visible on Tizen.

## [2.3.6] - 2026-12-21

### Fixed
- Direction-aware Left/Right for quality, speed, sleep timer, and microphone gain.
- Turning subtitles off now goes through the player's own toggle.
- Karaoke status text only draws on the watch page and keeps its style.
- Settings injection now checks the settings category list instead of the page title.
- The menu scroll timer no longer stacks.

## [2.3.5] - 2026-12-21

### Fixed
- The last card in the settings list (and in the category submenu) was cut off. The list now keeps a bottom margin and scrolls again after layout settles.

## [2.3.4] - 2026-12-21

### Improved
- Settings panel reduced to 40% width and 62% height, with smaller text.

## [2.3.3] - 2026-12-21

### Improved
- Settings panel is now half-width and translucent, with smaller text.

### Fixed
- The settings list now scrolls to the last row (the list itself is the scroll container).

## [2.3.2] - 2026-12-21

### Improved
- Redesigned the on-TV settings overlay. It has a category sidebar (Blocking / Playback / Appearance), card rows with switches, emoji labels, and a category submenu.

## [2.3.1] - 2026-12-21

### Added
- Per-video lyrics sync offset (0.5 s steps, -5 s to +5 s) in the settings menu.

### Fixed
- Prefer the LRCLIB result whose track duration is closest to the video. This reduces wrong lyrics.

## [2.3.0] - 2026-12-21

### Added
- Microphone input with monitoring through the TV speakers and adjustable gain.
- Vocal removal (center-channel cancellation) for karaoke playback.

## [2.2.1] - 2026-12-21

### Added
- The YouTube settings button ("Setelan") now also opens the mod settings menu, on top of YouTube's own panel.

## [2.2.0] - 2026-12-21

### Added
- Karaoke mode: synced lyrics from LRCLIB over the video, turned on/off from the settings menu.

## [2.1.5] - 2026-12-21

### Added
- Player-level controls in the settings menu: video quality lock (1080p/720p), subtitle toggle, autoplay-next toggle, and playback speed, using YouTube's own player API.
- Categories are now a submenu, so the settings list fits a 720p TV screen without scrolling.

### Fixed
- Audio kept playing in the background after leaving the watch page when a quality switch replaced the video element. The app now tracks and pauses every media element that ever played.

### Improved
- Semantic selector fallbacks for metadata dots and timestamps.

## [2.1.2] - 2026-12-21

### Added
- Playback speed control (0.75×–2×) in the settings menu. It is saved and applied to the video again.
- Sleep timer (15/30/60/90 minutes). Remaining time shows in the menu, and playback pauses automatically when time is up.
- Menu language switch (Indonesian/English), a reset-settings entry, and the active segment count on the SponsorBlock row.
- Scrollable settings list and a hold-Green fallback to open the menu when the Yellow key is not delivered.

## [2.1.1] - 2026-12-21

### Added
- On-TV settings menu. Press **Yellow** to open an overlay that can toggle SponsorBlock, every skip category, and the digital clock. Use the remote to move (Up/Down to pick, Left/Right/OK to change, Back to close).
- Menu changes are saved in `localStorage` and reload the skip segments for the current video.

### Fixed
- Tizen color keys were registered with wrong names (`ColorF0Green`, `ColorF0Yellow`, `ColorF0Blue`). Only Red was correct. They are now registered as `ColorF0Red`, `ColorF1Green`, `ColorF2Yellow`, and `ColorF3Blue`, so Green/Yellow/Blue keys are delivered to the app.

## [2.0.2] - 2026-12-21

### Fixed
- Remaining black boxes on the watch screen. YouTube TV's low-end `app-quality-root` profile is removed from the document. Metadata separator dots and timestamps are made transparent. The right-hand icon pill matches the normal translucent controls.

## [2.0.1] - 2026-12-21

### Fixed
- Black background behind the watch-overlay video title and channel metadata. `yt-formatted-string` backgrounds are transparent with a soft text shadow so text stays readable over bright frames.

## [2.0.0] - 2026-12-21

### Added
- SponsorBlock auto-skip with per-category defaults and `localStorage` overrides.
- Ad request blocking for `fetch`/XHR on top of the `JSON.parse` ad strip.
- Remote shortcuts: Red = clock, Green = SponsorBlock, Blue = reload.

### Improved
- Replaced the external TizenTube import with the project's own TV user script, embedded in the WASM at compile time (no third-party CDN).

## [1.2.0] - 2026-12-21

### Added
- Built-in no-ads `JSON.parse` patch and a project screenshot.

## [1.1.0] - 2026-12-17

### Added
- Initial release: Rust/WASM loader for YouTube TV on Tizen.
