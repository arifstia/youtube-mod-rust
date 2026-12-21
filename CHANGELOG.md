# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
