/*
 * YouTube Mod Rust — TV user script (self-contained, no external dependency).
 *
 * Injected into the YouTube TV document by the pure-ES5 loader. Provides:
 *  - SponsorBlock: fetch segments from sponsor.ajay.app and auto-skip them.
 *  - Ad request blocking: drop requests to known ad hosts (fetch + XHR).
 *  - UI cleanup: no black boxes behind watch-overlay titles/metadata, dots,
 *    timestamps and controls (strips YouTube TV's low-end `app-quality-root`
 *    profile plus a few targeted overrides).
 *  - Settings menu on TV: Yellow opens an overlay to toggle SponsorBlock,
 *    each skip category, the clock, karaoke mode and playback options,
 *    navigable with the remote.
 *  - Karaoke mode: synced lyrics from lrclib.net shown over the video.
 *  - Remote shortcuts: Green = SponsorBlock ON/OFF, Blue = reload the app.
 *
 * Settings live in localStorage:
 *  - ytmod_sb_enabled      '0' disables SponsorBlock (default: enabled)
 *  - ytmod_sb_categories   JSON object overriding category defaults
 *  - ytmod_clock_enabled   '0' hides the clock (default: shown)
 *  - ytmod_karaoke         '1' shows synced karaoke lyrics (default: off)
 */
(function () {
    'use strict';

    /* ---------- Diagnostic Ring-Buffer Logger & Unified Scheduler ---------- */
    var __ytmodLogs = [];
    var __YTM_MAX_LOGS = 40;
    function __ytmodLog(scope, err) {
        try {
            var msg = (err && err.message) ? err.message : String(err || '');
            var d = new Date();
            var ts = (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' +
                (d.getMinutes() < 10 ? '0' : '') + d.getMinutes() + ':' +
                (d.getSeconds() < 10 ? '0' : '') + d.getSeconds();
            __ytmodLogs.push('[' + ts + '] ' + scope + ': ' + msg);
            if (__ytmodLogs.length > __YTM_MAX_LOGS) __ytmodLogs.shift();
        } catch (e) {}
    }
    window.__ytmodLog = __ytmodLog;
    window.__ytmodDumpLogs = function () { return __ytmodLogs.slice(0); };

    var __ytmodTasks = [];
    var __ytmodSchedTick = 0;
    window.__ytmodPerfEco = true;
    try { window.__ytmodPerfEco = localStorage.getItem('ytmod_perf_mode') !== 'fast'; } catch (_) {}
    function __ytmodEvery(name, fn, ms) {
        __ytmodTasks.push({
            name: name,
            fn: fn,
            ms: ms || 1000,
            lastRun: 0
        });
    }
    setInterval(function () {
        __ytmodSchedTick++;
        // Otomatis melambat saat tab/aplikasi tersembunyi (document.hidden)
        if (document.hidden && (__ytmodSchedTick % 4 !== 0)) return;
        var now = Date.now();
        var i, task, effMs;
        for (i = 0; i < __ytmodTasks.length; i++) {
            task = __ytmodTasks[i];
            effMs = (window.__ytmodPerfEco && task.name !== 'sbSkip') ? Math.round(task.ms * 1.5) : task.ms;
            if (now - task.lastRun >= effMs) {
                task.lastRun = now;
                try {
                    task.fn();
                } catch (err) {
                    __ytmodLog('sched:' + task.name, err);
                }
            }
        }
    }, 250);

    if (window.__ytmodTV) return;
    window.__ytmodTV = true;

    var SB_API = 'https://sponsor.ajay.app/api/skipSegments';
    var CATS = ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'music_offtopic', 'filler'];
    var CAT_DEFAULT = {
        sponsor: true,
        selfpromo: true,
        interaction: true,
        intro: true,
        outro: true,
        preview: true,
        music_offtopic: true,
        filler: false
    };
    var ADBLOCK_KEY = 'ytmod_adblock_enabled';
    var SB_KEY = 'ytmod_sb_enabled';
    var CAT_KEY = 'ytmod_sb_categories';
    var KARAOKE_KEY = 'ytmod_karaoke';
    var LRC_SIZE_KEY = 'ytmod_lrc_size';
    var DIM_KEY = 'ytmod_dim';
    var SHORTS_KEY = 'ytmod_shorts_enabled';
    var AD_HOSTS = [
        'doubleclick.net',
        'googlesyndication.com',
        'googleadservices.com',
        'adservice.google.com',
        '2mdn.net'
    ];
    var TOAST_ID = 'ytmod-tv-toast';
    var KEY_GREEN = 404;
    var KEY_YELLOW = 405;
    var KEY_BLUE = 406;
    var KEY_ZERO = 48;
    var KEY_ONE = 49;
    var KEY_LEFT = 37;
    var KEY_UP = 38;
    var KEY_RIGHT = 39;
    var KEY_DOWN = 40;
    var KEY_ENTER = 13;
    var KEY_ESC = 27;
    var KEY_BACK = 10009;
    var KEY_REWIND = 412;
    var KEY_CH_UP = 427;
    var KEY_CH_DOWN = 428;
    var KEY_PAGE_UP = 33;
    var KEY_PAGE_DOWN = 34;

    // Tizen names the colour keys ColorF0Red / ColorF1Green / ColorF2Yellow /
    // ColorF3Blue. Registering the wrong name fails silently, so try each one
    // independently and keep going if a firmware does not know a key.
    var COLOR_KEYS = ['ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue', 'MediaRewind'];
    for (var ck = 0; ck < COLOR_KEYS.length; ck++) {
        try { tizen.tvinputdevice.registerKey(COLOR_KEYS[ck]); } catch (_) {}
    }

    function storageGet(k) {
        try { return localStorage.getItem(k); } catch (_) { return null; }
    }
    function storageSet(k, v) {
        try { localStorage.setItem(k, String(v)); } catch (_) {}
    }

    function adBlockEnabled() {
        return storageGet(ADBLOCK_KEY) !== '0';
    }
    function setAdBlockEnabled(v) {
        storageSet(ADBLOCK_KEY, v ? '1' : '0');
    }
    function shortsEnabled() {
        return storageGet(SHORTS_KEY) !== '0';
    }
    function applyShortsVisibility() {
        var id = 'ytmod-hide-shorts-style';
        var existing = document.getElementById(id);
        if (shortsEnabled()) {
            if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
            return;
        }
        if (existing) return;
        var st = document.createElement('style');
        st.id = id;
        st.textContent =
            'ytlr-reel-shelf-renderer,ytlr-shorts-shelf-renderer,' +
            'ytlr-guide-entry-renderer[aria-label*="Shorts" i],' +
            'ytlr-pivot-bar-item-renderer[aria-label*="Shorts" i],' +
            'ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts]{' +
            'display:none !important;height:0 !important;min-height:0 !important;margin:0 !important;padding:0 !important;overflow:hidden !important;}' +
            '.ytmod-shorts-collapsed{display:none !important;height:0 !important;min-height:0 !important;margin:0 !important;padding:0 !important;overflow:hidden !important;}';
        (document.head || document.documentElement).appendChild(st);
    }
    function setShortsEnabled(v) {
        storageSet(SHORTS_KEY, v ? '1' : '0');
        applyShortsVisibility();
        collapseShortsSidebarGap();
        closeMenu();
        toast(v ? t('shortsShownToast') : t('shortsHiddenToast'));
        setTimeout(function () {
            try { window.opener.postMessage({ action: 'reload' }, '*'); } catch (_) {}
        }, 350);
    }
    function sbEnabled() {
        return storageGet(SB_KEY) !== '0';
    }
    function setSbEnabled(v) {
        storageSet(SB_KEY, v ? '1' : '0');
    }
    function categoryEnabled(cat) {
        var overrides = null;
        var raw = storageGet(CAT_KEY);
        if (raw) {
            try { overrides = JSON.parse(raw); } catch (_) { overrides = null; }
        }
        if (overrides && typeof overrides[cat] === 'boolean') {
            return overrides[cat];
        }
        return CAT_DEFAULT[cat] !== false;
    }

    /* ---------- UI cleanup ---------- */

    // YouTube TV paints solid black boxes behind overlay text and uses opaque
    // dark pills when the low-end `app-quality-root` profile is active. Make
    // those backgrounds transparent, match the right-hand icon pill to the
    // translucent buttons, and add a soft shadow if the profile is ever active.
    function injectStyle() {
        if (document.getElementById('ytmod-tv-style')) return;
        var st = document.createElement('style');
        st.id = 'ytmod-tv-style';
        st.textContent =
            'yt-formatted-string{background-color:transparent !important;}' +
            'ytlr-ad-slot-renderer,ytlr-ad-renderer,ytlr-in-feed-ad-layout-renderer,ytlr-promoted-sparkles-web-renderer,[data-type="ad"]{display:none !important;}' +
            '.clJQEe{background-color:rgba(255,255,255,.1) !important;}' +
            '.app-quality-root .V7jTHe,.app-quality-root .g6XRz,.app-quality-root ytlr-progress-bar span{background-color:transparent !important;}' +
            '.app-quality-root .h51Ydb .QFqCxd::before,.app-quality-root ytlr-video-metadata-line span::before{background-color:transparent !important;}' +
            '.app-quality-root .UMztjd.CgA6bd:not(.lu66D):not(.A3hNWd):not(.uSQz4c){background-color:transparent !important;}' +
            '.app-quality-root .k0HoAc yt-formatted-string{text-shadow:0 1px 3px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.7) !important;}' +
            '#ytmod-tv-menu,#ytmod-tv-menu *{box-sizing:border-box;}' +
            '#ytmod-tv-menu{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483646;' +
            'display:none;align-items:stretch;justify-content:flex-end;padding:20px;background:rgba(0,0,0,.18);' +
            'font-family:SamsungOne,Roboto,Arial,Helvetica,sans-serif;}' +
            '.m-shell{display:flex;flex-direction:column;width:34%;max-width:440px;min-width:340px;height:100%;max-height:100%;' +
            'background:rgba(18,22,32,.78);' +
            'border:1px solid rgba(255,255,255,.14);border-radius:26px;' +
            'overflow:hidden;box-shadow:-16px 0 48px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.10);}' +
            '.m-head{flex:none;display:flex;align-items:center;justify-content:space-between;padding:18px 20px 14px;' +
            'border-bottom:1px solid rgba(255,255,255,.08);}' +
            '.m-head-left{display:flex;flex-direction:column;min-width:0;}' +
            '.m-brand{display:flex;align-items:center;}' +
            '.m-brand-yt{font-size:21px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;line-height:1.1;}' +
            '.m-brand-mod{margin-left:6px;font-size:21px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;line-height:1.1;}' +
            '.m-brand-dot{width:9px;height:9px;border-radius:50%;background:#ff2e2e;margin-left:8px;flex:none;}' +
            '.m-sub-row{display:flex;align-items:center;margin-top:7px;}' +
            '.m-ver-pill{padding:2px 9px;border-radius:99px;background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.14);font-size:11.5px;font-weight:600;color:rgba(255,255,255,.82);white-space:nowrap;}' +
            '.m-sub{margin-left:8px;font-size:11.5px;color:rgba(255,255,255,.58);white-space:nowrap;}' +
            '.m-pos{margin-left:8px;font-size:11px;font-weight:700;color:#fff;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.16);padding:2px 8px;border-radius:99px;white-space:nowrap;display:none;}' +
            '.m-close-btn{flex:none;width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;' +
            'background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:rgba(255,255,255,.88);font-size:16px;font-weight:600;cursor:pointer;' +
            '-webkit-transition:background .14s ease,border-color .14s ease;transition:background .14s ease,border-color .14s ease;}' +
            '.m-close-btn:hover{background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.28);color:#fff;}' +
            '.m-main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;padding:12px 16px 8px;overflow:hidden;}' +
            '.m-list-wrap{position:relative;flex:1 1 0%;min-height:0;height:0;display:flex;overflow:hidden;}' +
            '.m-list{position:relative;flex:1 1 0%;min-height:0;min-width:0;overflow:hidden;padding-right:4px;}' +
            '.m-track{position:relative;padding-bottom:8px;-webkit-transition:-webkit-transform .16s ease-out;transition:transform .16s ease-out;}' +
            '.m-scrollbar{position:relative;flex:none;width:3px;border-radius:2px;background:rgba(255,255,255,.10);margin:4px 0 8px 3px;display:none;}' +
            '.m-thumb{position:absolute;left:0;right:0;top:0;height:28px;border-radius:2px;background:rgba(255,255,255,.45);}' +
            '.mcard{display:flex;align-items:center;justify-content:space-between;background:rgba(255,255,255,.06);' +
            'border-radius:16px;padding:11px 14px;margin-bottom:7px;border:1px solid rgba(255,255,255,.08);' +
            '-webkit-transition:background .12s ease,border-color .12s ease;transition:background .12s ease,border-color .12s ease;}' +
            '.mcard.sel{background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.32);box-shadow:inset 3px 0 0 #ff2e2e;}' +
            '.mcard.danger .mtitle{color:#fecaca;}' +
            '.mcard.danger.sel{background:rgba(239,68,68,.24);border-color:rgba(252,165,165,.60);box-shadow:inset 3px 0 0 #ef4444;}' +
            '.mcard.info{opacity:.78;}' +
            '.mtext{min-width:0;flex:1;overflow-wrap:break-word;}' +
            '.mtitle{font-size:15.5px;font-weight:600;color:#ffffff;letter-spacing:-0.1px;line-height:1.25;}' +
            '.msub{margin-top:2px;font-size:12px;color:rgba(255,255,255,.64);line-height:1.3;}' +
            '.mval{margin-left:10px;font-size:13px;font-weight:600;color:#e5e7eb;white-space:nowrap;}' +
            '.mval.mchev{font-size:18px;color:rgba(255,255,255,.72);padding-right:2px;}' +
            '.mcard.sel .mval.mchev{color:#fff;}' +
            '.mval-pill{display:inline-flex;align-items:center;margin-left:10px;padding:4px 12px;border-radius:99px;' +
            'background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);color:#f3f4f6;font-size:12.5px;font-weight:600;white-space:nowrap;}' +
            '.mcard.sel .mval-pill{background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.36);color:#fff;}' +
            '.marr{color:rgba(255,255,255,.62);font-size:10px;padding:0 4px;}' +
            '.mcard.sel .marr{color:#fff;}' +
            '.msw{position:relative;width:44px;height:24px;border-radius:12px;background:rgba(255,255,255,.22);flex:none;margin-left:12px;' +
            '-webkit-transition:background .15s ease;transition:background .15s ease;}' +
            '.msw.on{background:#ff2e2e;}' +
            '.mknob{position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#ffffff;' +
            'box-shadow:0 1px 3px rgba(0,0,0,.35);-webkit-transition:left .15s ease;transition:left .15s ease;}' +
            '.msw.on .mknob{left:23px;background:#ffffff;}' +
            '.m-crumb{display:none;align-items:center;margin-bottom:8px;padding:8px 12px;border-radius:14px;background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.14);font-size:13px;font-weight:600;color:#fff;flex:none;cursor:pointer;}' +
            '.m-crumb-arr{color:#ff2e2e;font-size:16px;margin-right:7px;line-height:1;}' +
            '.mcard.back-row{margin-bottom:8px;background:rgba(255,255,255,.09);}' +
            '.mtab,.mcard,.m-close-btn,.m-crumb{cursor:pointer;}' +
            '.mcard:not(.info):hover:not(.sel){background:rgba(255,255,255,.10);}' +
            '.m-crumb:hover{background:rgba(255,255,255,.16);}' +
            '.mcard.info{cursor:default;}' +
            '.m-bottom{flex:none;border-top:1px solid rgba(255,255,255,.08);background:rgba(12,15,24,.34);padding:8px 8px 6px;}' +
            '.m-tabs{display:flex;align-items:stretch;justify-content:space-between;}' +
            '.m-tabs.is-sub{opacity:.42;}' +
            '.mtab{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:6px 2px;border-radius:12px;' +
            'color:rgba(255,255,255,.62);font-size:10.5px;font-weight:600;text-align:center;border:1px solid transparent;' +
            '-webkit-transition:background .14s ease,color .14s ease,border-color .14s ease;transition:background .14s ease,color .14s ease,border-color .14s ease;}' +
            '.mtab-ico{font-size:17px;line-height:1.1;margin-bottom:3px;}' +
            '.mtab-txt{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
            '.mtab:hover:not(.focus){background:rgba(255,255,255,.08);color:#fff;}' +
            '.mtab.sel{color:#ff2e2e;}' +
            '.mtab.focus{background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.32);color:#ffffff;}' +
            '.m-hint{flex:none;margin-top:4px;padding:2px 6px;font-size:10.5px;font-weight:500;color:rgba(255,255,255,.52);text-align:center;line-height:1.25;}' +
            '.m-credit{flex:none;margin-top:3px;font-size:10px;font-weight:600;letter-spacing:0.3px;color:rgba(255,255,255,.46);text-align:center;}' +
            '.m-gesture{flex:none;width:104px;height:4px;border-radius:2px;background:rgba(255,255,255,.32);margin:5px auto 2px;}' +
            '.m-shell[dir="rtl"] .m-brand-mod{margin-left:0;margin-right:6px;}' +
            '.m-shell[dir="rtl"] .m-brand-dot{margin-left:0;margin-right:8px;}' +
            '.m-shell[dir="rtl"] .m-sub,.m-shell[dir="rtl"] .m-pos{margin-left:0;margin-right:8px;}' +
            '.m-shell[dir="rtl"] .mval,.m-shell[dir="rtl"] .mval-pill{margin-left:0;margin-right:10px;}' +
            '.m-shell[dir="rtl"] .msw{margin-left:0;margin-right:12px;}' +
            '.m-shell[dir="rtl"] .m-crumb-arr{margin-right:0;margin-left:7px;}' +
            '.m-shell[dir="rtl"] .m-list{padding-right:0;padding-left:4px;}' +
            '.m-shell[dir="rtl"] .mcard.sel{box-shadow:inset -3px 0 0 #ff2e2e;}' +
            '.m-shell[dir="rtl"] .mcard.danger.sel{box-shadow:inset -3px 0 0 #ef4444;}' +
            '#ytmod-karaoke{position:fixed;left:0;right:0;bottom:140px;z-index:2147483600;' +
            'text-align:center;pointer-events:none;padding:0 60px;font-family:Arial,sans-serif;}' +
            '#ytmod-karaoke .yk-cur{font-size:42px;font-weight:bold;color:#fff;' +
            'text-shadow:0 2px 8px #000,0 0 4px #000;}' +
            '#ytmod-karaoke .yk-next{margin-top:8px;font-size:26px;color:rgba(255,255,255,.65);' +
            'text-shadow:0 2px 6px #000;}' +
            '#ytmod-karaoke.yk-sm .yk-cur{font-size:32px;}' +
            '#ytmod-karaoke.yk-sm .yk-next{font-size:20px;}' +
            '#ytmod-karaoke.yk-lg .yk-cur{font-size:52px;}' +
            '#ytmod-karaoke.yk-lg .yk-next{font-size:32px;}' +
            '#ytmod-dim{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483500;' +
            'pointer-events:none;background:#000;opacity:0;}';
        (document.head || document.documentElement).appendChild(st);
    }
    injectStyle();
    applyShortsVisibility();

    // `app-quality-root` is YouTube TV's reduced-effects profile: it swaps the
    // normal text shadows and translucent controls for solid black boxes (title,
    // metadata bullets, timestamps, Deskripsi/next/settings controls). Strip it
    // so YouTube's regular styling is used, and keep stripping it if re-added.
    var aqObserver = null;
    function forceHqUiEnabled() {
        return storageGet('ytmod_force_hq_ui') === '1';
    }
    function stripAppQuality() {
        if (!forceHqUiEnabled()) return;
        var body = document.body;
        if (body && body.classList && body.classList.contains('app-quality-root')) {
            body.classList.remove('app-quality-root');
        }
    }
    function watchBody() {
        if (!forceHqUiEnabled() || aqObserver || !document.body) return;
        aqObserver = new MutationObserver(stripAppQuality);
        aqObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    function initAppQualityFix() {
        if (!forceHqUiEnabled()) return;
        stripAppQuality();
        watchBody();
    }
    if (forceHqUiEnabled()) {
        if (document.body) {
            initAppQualityFix();
        } else {
            document.addEventListener('DOMContentLoaded', initAppQualityFix);
            var bootObserver = new MutationObserver(function () {
                if (!document.body) return;
                initAppQualityFix();
                bootObserver.disconnect();
            });
            bootObserver.observe(document.documentElement, { childList: true });
        }
    }

    /* ---------- thumbnail kualitas tinggi ---------- */

    // YouTube TV sering memuat thumbnail resolusi kecil (default/mq/hq/sd)
    // baik melalui <img src/srcset> maupun CSS background-image pada tile div.
    // Naikkan ke maxresdefault (1080p) atau hq720 (720p) tanpa parameter ?sqp=
    // dengan fallback otomatis bila file tidak tersedia atau mengembalikan 120x90.
    var THUMB_ID_RE = /\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\//;
    var THUMB_LOW_RE = /\/(default|hqdefault|mqdefault|sddefault)\.(jpg|webp|png)/;
    var THUMB_BG_URL_RE = /url\((['"]?)(https?:\/\/i(?:\d)?\.ytimg\.com\/vi(?:_webp)?\/[^'")]+)\1\)/i;
    var THUMB_QUALITY_KEY = 'ytmod_thumb_quality';
    var THUMB_QUALITIES = ['360', '720', '1080'];
    var thumbsUpgraded = 0;

    function thumbQuality() {
        var q = storageGet(THUMB_QUALITY_KEY);
        return THUMB_QUALITIES.indexOf(q) >= 0 ? q : '1080';
    }
    function cycleThumbQuality(dir) {
        var idx = THUMB_QUALITIES.indexOf(thumbQuality());
        if (idx < 0) idx = 2;
        var step = dir < 0 ? -1 : 1;
        storageSet(THUMB_QUALITY_KEY, THUMB_QUALITIES[(idx + step + THUMB_QUALITIES.length) % THUMB_QUALITIES.length]);
    }
    function thumbFallbacks(q) {
        if (q === '360') return ['hqdefault.jpg', 'mqdefault.jpg'];
        if (q === '720') return ['hq720.jpg', 'sddefault.jpg', 'hqdefault.jpg'];
        return ['maxresdefault.jpg', 'hq720.jpg', 'sddefault.jpg', 'hqdefault.jpg'];
    }
    function thumbQualityLabel(q) {
        if (q === '1080') return 'Max (HD)';
        return q + 'p';
    }
    function thumbUrlFor(id, file) {
        return 'https://i.ytimg.com/vi/' + id + '/' + file;
    }
    function extractThumbId(url) {
        if (!url || url.indexOf('ytimg.com') < 0) return null;
        var m = THUMB_ID_RE.exec(url);
        return m ? m[1] : null;
    }
    function applyThumbQuality(img) {
        var id = img.__ytmodVideoId;
        if (!id) return;
        var files = thumbFallbacks(thumbQuality());
        var q = thumbQuality();
        img.__ytmodFiles = files;
        img.__ytmodTry = 0;
        img.__ytmodQuality = q;
        if (img.removeAttribute && img.getAttribute && img.getAttribute('srcset')) {
            try { img.removeAttribute('srcset'); } catch (_) {}
        }
        function tryNext() {
            if (img.__ytmodVideoId !== id) return;
            img.__ytmodTry++;
            if (img.__ytmodTry < img.__ytmodFiles.length) {
                var nextUrl = thumbUrlFor(id, img.__ytmodFiles[img.__ytmodTry]);
                if (img.src !== nextUrl) img.src = nextUrl;
            } else if (img.__ytmodOriginal) {
                img.onerror = null;
                img.onload = null;
                if (img.src !== img.__ytmodOriginal) img.src = img.__ytmodOriginal;
            } else {
                img.onerror = null;
                img.onload = null;
            }
        }
        img.onerror = tryNext;
        img.onload = function () {
            // YouTube mengembalikan placeholder abu-abu 120x90 dengan HTTP 200
            // jika maxresdefault.jpg / hq720.jpg tidak tersedia untuk video tsb.
            if (img.naturalWidth && img.naturalWidth <= 120 && img.__ytmodTry < img.__ytmodFiles.length - 1) {
                tryNext();
            }
        };
        var target = thumbUrlFor(id, files[0]);
        if (img.src !== target) img.src = target;
    }
    function upgradeThumb(img) {
        var curSrc = img.src || (img.getAttribute && img.getAttribute('src')) || '';
        var id = extractThumbId(curSrc);
        if (!id) return;
        var q = thumbQuality();
        // Dukung elemen <img> yang di-recycle oleh YouTube TV untuk video baru.
        if (img.__ytmodVideoId !== id) {
            if (!THUMB_LOW_RE.test(curSrc)) return;
            img.__ytmodThumb = true;
            img.__ytmodVideoId = id;
            img.__ytmodOriginal = curSrc;
            applyThumbQuality(img);
            thumbsUpgraded++;
        } else if (img.__ytmodQuality !== q || THUMB_LOW_RE.test(curSrc) && q !== '360') {
            applyThumbQuality(img);
        }
    }
    function probeAndSetBg(el, id, originalUrl, q) {
        var files = thumbFallbacks(q);
        var idx = 0;
        el.__ytmodBgId = id;
        el.__ytmodBgQuality = q;
        el.__ytmodBgOrig = originalUrl;
        function attempt() {
            if (el.__ytmodBgId !== id || el.__ytmodBgQuality !== q) return;
            if (idx >= files.length) {
                el.style.backgroundImage = 'url("' + originalUrl + '")';
                return;
            }
            var candidate = thumbUrlFor(id, files[idx]);
            var probe = new Image();
            probe.onload = function () {
                if (el.__ytmodBgId !== id || el.__ytmodBgQuality !== q) return;
                if (probe.naturalWidth && probe.naturalWidth <= 120 && idx < files.length - 1) {
                    idx++;
                    attempt();
                    return;
                }
                el.style.backgroundImage = 'url("' + candidate + '")';
            };
            probe.onerror = function () {
                if (el.__ytmodBgId !== id || el.__ytmodBgQuality !== q) return;
                idx++;
                attempt();
            };
            probe.src = candidate;
        }
        attempt();
    }
    function upgradeBgThumb(el) {
        var st = el.style && el.style.backgroundImage;
        if (!st || st.indexOf('ytimg.com') < 0) return;
        var m = THUMB_BG_URL_RE.exec(st);
        if (!m) return;
        var rawUrl = m[2];
        var id = extractThumbId(rawUrl);
        if (!id) return;
        var q = thumbQuality();
        if (el.__ytmodBgId !== id) {
            if (!THUMB_LOW_RE.test(rawUrl)) return;
            thumbsUpgraded++;
            probeAndSetBg(el, id, rawUrl, q);
        } else if (el.__ytmodBgQuality !== q) {
            probeAndSetBg(el, id, el.__ytmodBgOrig || rawUrl, q);
        }
    }
    function scanThumbSubtree(node) {
        if (!node) return;
        if (node.nodeType === 1) {
            if (node.tagName === 'IMG') {
                upgradeThumb(node);
            } else if (node.style && node.style.backgroundImage && node.style.backgroundImage.indexOf('ytimg.com') >= 0) {
                upgradeBgThumb(node);
            }
        }
        if (!node.querySelectorAll) return;
        var imgs = node.querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) upgradeThumb(imgs[i]);
        var styled = node.querySelectorAll('[style*="ytimg.com"]');
        for (var k = 0; k < styled.length; k++) upgradeBgThumb(styled[k]);
    }
    function upgradeThumbs() {
        scanThumbSubtree(document);
    }
    function reapplyThumbs() {
        scanThumbSubtree(document);
    }
    var thumbPending = [];
    var thumbTimer = null;
    var thumbObserver = null;
    function flushThumbQueue() {
        thumbTimer = null;
        if (!thumbPending.length) return;
        var batch = thumbPending;
        thumbPending = [];
        for (var i = 0; i < batch.length; i++) {
            scanThumbSubtree(batch[i]);
        }
    }
    function queueThumbNode(node) {
        if (!node || (node.nodeType !== 1 && node !== document)) return;
        if (thumbPending.length < 120) {
            thumbPending.push(node);
        }
        if (!thumbTimer) {
            thumbTimer = setTimeout(flushThumbQueue, 250);
        }
    }
    function scheduleThumbs() {
        queueThumbNode(document);
    }
    function attachThumbObserver() {
        if (thumbObserver || !window.MutationObserver) return;
        var target = document.body || document.documentElement;
        if (!target) return;
        thumbObserver = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var m = mutations[i];
                if (m.type === 'attributes') {
                    if (m.target && m.target.tagName === 'IMG') {
                        upgradeThumb(m.target);
                    }
                } else if (m.addedNodes && m.addedNodes.length) {
                    for (var j = 0; j < m.addedNodes.length; j++) {
                        var added = m.addedNodes[j];
                        if (added && added.nodeType === 1) queueThumbNode(added);
                    }
                }
            }
        });
        thumbObserver.observe(target, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['src']
        });
    }
    attachThumbObserver();
    if (!document.body) {
        document.addEventListener('DOMContentLoaded', function () {
            attachThumbObserver();
            scheduleThumbs();
        });
    }
    scheduleThumbs();
    // Pengaman berkala ringan untuk thumbnail yang di-recycle tanpa mutasi langsung.
    __ytmodEvery('thumbs', upgradeThumbs, 8000);

    /* ---------- ad request blocking ---------- */

    function hostOf(url) {
        try { return new URL(String(url), location.href).hostname; } catch (_) { return ''; }
    }
    function isAdUrl(url) {
        if (!adBlockEnabled()) return false;
        var h = hostOf(url);
        if (!h) return false;
        for (var i = 0; i < AD_HOSTS.length; i++) {
            var d = AD_HOSTS[i];
            if (h === d || h.slice(-(d.length + 1)) === '.' + d) return true;
        }
        return false;
    }

    if (typeof window.fetch === 'function' && !window.__ytmodFetchPatched) {
        window.__ytmodFetchPatched = true;
        var origFetch = window.fetch;
        window.fetch = function (input) {
            var url = typeof input === 'string' ? input : (input && input.url);
            if (isAdUrl(url)) {
                return Promise.resolve(new Response(null, { status: 204, statusText: 'No Content' }));
            }
            return origFetch.apply(this, arguments);
        };
    }

    if (window.XMLHttpRequest && !window.__ytmodXhrPatched) {
        window.__ytmodXhrPatched = true;
        var origOpen = XMLHttpRequest.prototype.open;
        var origSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function () {
            var url = arguments[1];
            if (isAdUrl(url)) {
                this.__ytmodAd = true;
                return origOpen.call(this, arguments[0], 'about:blank', true);
            }
            this.__ytmodAd = false;
            return origOpen.apply(this, arguments);
        };
        XMLHttpRequest.prototype.send = function () {
            if (this.__ytmodAd) {
                var xhr = this;
                setTimeout(function () {
                    try { xhr.dispatchEvent(new ProgressEvent('error')); } catch (_) {}
                }, 0);
                return;
            }
            return origSend.apply(this, arguments);
        };
    }

    /* ---------- media tracking ---------- */

    // Keep references to every media element that ever started playing, even
    // after YouTube detaches it from the DOM (a quality switch can replace the
    // video element while the old one keeps playing audio in the background).
    var mediaSeen = [];
    if (window.HTMLMediaElement && !window.__ytmodMediaTracked) {
        window.__ytmodMediaTracked = true;
        var origPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            try {
                if (mediaSeen.indexOf(this) < 0) {
                    mediaSeen.push(this);
                    if (mediaSeen.length > 20) mediaSeen.shift();
                }
            } catch (_) {}
            return origPlay.apply(this, arguments);
        };
    }

    /* ---------- toast ---------- */

    function toast(msg) {
        try {
            var prev = document.getElementById(TOAST_ID);
            if (prev && prev.parentNode) prev.parentNode.removeChild(prev);
            var fadeOn = (typeof fadeFxEnabled === 'function') ? fadeFxEnabled() : true;
            var t = document.createElement('div');
            t.id = TOAST_ID;
            t.textContent = msg;
            t.style.cssText = 'position:fixed;bottom:48px;left:50%;-webkit-transform:translateX(-50%);transform:translateX(-50%);' +
                'z-index:2147483647;padding:10px 16px;border-radius:8px;background:rgba(12,14,20,0.88);' +
                'border:1px solid rgba(255,255,255,0.14);box-shadow:0 8px 24px rgba(0,0,0,0.45);' +
                'color:#fff;font-family:Arial,sans-serif;font-size:16px;pointer-events:none;' +
                (fadeOn ? 'opacity:0;-webkit-transition:opacity 0.25s ease;transition:opacity 0.25s ease;' : 'opacity:1;');
            (document.body || document.documentElement).appendChild(t);
            if (fadeOn) {
                setTimeout(function () { t.style.opacity = '1'; }, 16);
                setTimeout(function () {
                    t.style.opacity = '0';
                    setTimeout(function () {
                        if (t.parentNode) t.parentNode.removeChild(t);
                    }, 280);
                }, 2200);
            } else {
                setTimeout(function () {
                    if (t.parentNode) t.parentNode.removeChild(t);
                }, 2200);
            }
        } catch (_) {}
    }

    /* ---------- SponsorBlock ---------- */

    var currentVideoId = null;
    var segments = [];
    var cache = {};
    var cacheOrder = [];
    var SB_CACHE_MAX = 40;
    var requested = {};
    function putSbCache(vid, arr) {
        if (!cache[vid]) cacheOrder.push(vid);
        cache[vid] = arr;
        while (cacheOrder.length > SB_CACHE_MAX) {
            var oldVid = cacheOrder.shift();
            if (oldVid && oldVid !== currentVideoId) {
                delete cache[oldVid];
                delete requested[oldVid];
            }
        }
    }
    var skippedSegments = {};
    var lastSkipToast = 0;
    var lastSkip = null;
    var skipIgnoreUntil = 0;
    var skipCooldownUntil = 0;

    function resetSkipState() {
        skippedSegments = {};
        lastSkip = null;
        skipIgnoreUntil = 0;
        skipCooldownUntil = 0;
    }

    function segKey(s) {
        return Number(s.start).toFixed(2) + '-' + Number(s.end).toFixed(2) + '-' + (s.category || '');
    }

    function videoIdFromHash() {
        var m = (location.hash || '').match(/[?&]v=([A-Za-z0-9_-]{11})/);
        return m ? m[1] : null;
    }

    function wantedCategories() {
        var out = [];
        for (var i = 0; i < CATS.length; i++) {
            if (categoryEnabled(CATS[i])) out.push(CATS[i]);
        }
        return out;
    }

    function loadSegments(vid) {
        if (!vid) return;
        if (cache[vid]) {
            segments = cache[vid];
            return;
        }
        segments = [];
        if (!sbEnabled() || requested[vid]) return;
        var cats = wantedCategories();
        if (!cats.length) return;
        requested[vid] = true;
        var url = SB_API + '?videoID=' + encodeURIComponent(vid) +
            '&categories=' + encodeURIComponent(JSON.stringify(cats));
        fetch(url).then(function (r) {
            return r.ok ? r.json() : [];
        }).then(function (list) {
            var arr = [];
            if (Array.isArray(list)) {
                for (var i = 0; i < list.length; i++) {
                    var s = list[i];
                    if (!s || !Array.isArray(s.segment) || s.segment.length < 2) continue;
                    if (s.actionType && s.actionType !== 'skip') continue;
                    if (!categoryEnabled(s.category)) continue;
                    var start = Number(s.segment[0]);
                    var end = Number(s.segment[1]);
                    if (!isFinite(start) || !isFinite(end) || start < 0 || end <= start + 0.25) continue;
                    arr.push({
                        start: start,
                        end: end,
                        category: s.category
                    });
                }
            }
            arr.sort(function (a, b) { return a.start - b.start; });
            putSbCache(vid, arr);
            if (currentVideoId === vid) segments = arr;
            if (arr.length) toast(t('toastSbSegs').replace('{n}', arr.length));
        }).catch(function () {
            delete requested[vid];
        });
    }

    function refreshSb() {
        var vid = videoIdFromHash();
        if (vid !== currentVideoId) {
            currentVideoId = vid;
            resetSkipState();
        }
        if (!sbEnabled()) {
            segments = [];
            return;
        }
        if (!vid) return;
        if (cache[vid]) segments = cache[vid];
        else loadSegments(vid);
    }

    function skipTick() {
        var vid = videoIdFromHash();
        if (vid !== currentVideoId) {
            currentVideoId = vid;
            segments = [];
            resetSkipState();
            if (sbEnabled()) loadSegments(vid);
        }
        if (!sbEnabled() || !segments.length) return;
        var v = document.querySelector('video');
        if (!v || !isFinite(v.currentTime)) return;
        if (v.ended || v.seeking || (typeof v.readyState === 'number' && v.readyState < 1)) return;
        var cur = v.currentTime;
        var dur = (isFinite(v.duration) && v.duration > 0) ? v.duration : 0;
        var now = Date.now();
        if (now < skipIgnoreUntil || now < skipCooldownUntil) return;
        for (var i = 0; i < segments.length; i++) {
            var s = segments[i];
            if (!categoryEnabled(s.category)) continue;
            var key = segKey(s);
            if (skippedSegments[key]) continue;
            if (dur && s.start >= dur - 0.75) {
                skippedSegments[key] = true;
                continue;
            }
            if (cur >= s.start - 0.25 && cur < s.end - 0.2) {
                var targetEnd = s.end;
                var consumedKeys = [key];
                for (var j = i + 1; j < segments.length; j++) {
                    var nxt = segments[j];
                    if (!categoryEnabled(nxt.category)) continue;
                    var nxtKey = segKey(nxt);
                    if (skippedSegments[nxtKey]) continue;
                    if (nxt.start <= targetEnd + 0.25) {
                        if (nxt.end > targetEnd) targetEnd = nxt.end;
                        consumedKeys.push(nxtKey);
                    } else {
                        break;
                    }
                }
                for (var k = 0; k < consumedKeys.length; k++) {
                    skippedSegments[consumedKeys[k]] = true;
                }
                var isEndSeg = dur > 0 && targetEnd >= dur - 0.75;
                var safeEnd = isEndSeg ? Math.max(0, dur - 0.25) : targetEnd;
                if (dur > 0 && safeEnd > dur - 0.25) safeEnd = Math.max(0, dur - 0.25);
                if (safeEnd <= cur + 0.2) continue;
                lastSkip = { from: cur, to: safeEnd, at: now, category: s.category };
                skipCooldownUntil = now + 1200;
                try {
                    v.currentTime = safeEnd;
                } catch (_) {
                    continue;
                }
                if (now - lastSkipToast > 1500) {
                    lastSkipToast = now;
                    toast(t('toastSbSkip').replace('{cat}', catLabel(s.category)).replace('{sec}', Math.round(safeEnd - s.start)));
                }
                break;
            }
        }
    }

    __ytmodEvery('sbSkip', skipTick, 250);

    /* ---------- karaoke (lirik tersinkron dari LRCLIB) ---------- */

    var KARAOKE_ID = 'ytmod-karaoke';
    var LRC_API = 'https://lrclib.net/api/search?q=';
    var LRC_FETCH_TIMEOUT_MS = 9000;
    var LRC_MAX_RETRIES = 4;
    var LRC_RETRY_DELAYS = [4000, 8000, 15000, 25000];
    var karaokeLines = [];
    var karaokeIndex = -1;
    var karaokeVid = null;
    var karaokePlain = false;
    // idle | pending | loading | loaded | error | empty
    var karaokeState = 'idle';
    var karaokeAttempts = 0;
    var karaokeRetryAt = 0;
    var karaokeTimer = null;
    var karaokeReqId = 0;
    var karaokeAbort = null;
    var karaokeLastVid = null;
    var karaokeLastTitle = '';
    var karaokeVidChangedAt = 0;
    var karaokeMsg = '';
    var LRC_SIZES = ['sm', 'md', 'lg'];
    function lyricsSize() {
        var s = storageGet(LRC_SIZE_KEY);
        return LRC_SIZES.indexOf(s) >= 0 ? s : 'md';
    }
    function applyLyricsSize() {
        var el = document.getElementById(KARAOKE_ID);
        if (!el) return;
        var sz = lyricsSize();
        el.className = sz === 'md' ? '' : ('yk-' + sz);
    }
    function cycleLyricsSize(dir) {
        var idx = LRC_SIZES.indexOf(lyricsSize());
        if (idx < 0) idx = 1;
        var step = dir < 0 ? -1 : 1;
        storageSet(LRC_SIZE_KEY, LRC_SIZES[(idx + step + LRC_SIZES.length) % LRC_SIZES.length]);
        applyLyricsSize();
    }
    function lyricsSizeLabel() {
        var s = lyricsSize();
        if (s === 'sm') return t('sizeSmall');
        if (s === 'lg') return t('sizeLarge');
        return t('sizeMedium');
    }

    function cancelKaraokeWork() {
        karaokeReqId++;
        if (karaokeTimer) {
            clearTimeout(karaokeTimer);
            karaokeTimer = null;
        }
        if (karaokeAbort) {
            try { karaokeAbort.abort(); } catch (_) {}
            karaokeAbort = null;
        }
    }
    function resetKaraokeState(clearLastTitle) {
        cancelKaraokeWork();
        karaokeLines = [];
        karaokeIndex = -1;
        karaokeVid = null;
        karaokePlain = false;
        karaokeState = 'idle';
        karaokeAttempts = 0;
        karaokeRetryAt = 0;
        karaokeMsg = '';
        if (clearLastTitle) {
            karaokeLastVid = null;
            karaokeLastTitle = '';
            karaokeVidChangedAt = 0;
        }
    }
    function karaokeVideoId() {
        var vid = videoIdFromHash();
        if (vid) return vid;
        var p = playerEl();
        if (p && typeof p.getVideoData === 'function') {
            try {
                var vd = p.getVideoData();
                var pid = vd && vd.video_id ? String(vd.video_id) : '';
                if (/^[A-Za-z0-9_-]{11}$/.test(pid)) return pid;
            } catch (_) {}
        }
        return null;
    }
    function karaokeEnabled() {
        return storageGet(KARAOKE_KEY) === '1';
    }
    function setKaraoke(v) {
        storageSet(KARAOKE_KEY, v ? '1' : '0');
        resetKaraokeState(true);
        if (!v) {
            removeKaraoke();
        } else {
            if (document.body && document.body.classList && document.body.classList.contains('WEB_PAGE_TYPE_WATCH')) {
                karaokeMsg = t('toastLrcSearching');
                renderKaraoke(karaokeMsg);
            }
            scheduleLyrics(false);
        }
    }
    function retryKaraoke() {
        if (!karaokeEnabled()) {
            setKaraoke(true);
            return;
        }
        resetKaraokeState(false);
        karaokeMsg = t('toastLrcSearching');
        renderKaraoke(karaokeMsg);
        scheduleLyrics(true);
    }
    function currentVideoInfo() {
        var title = '';
        var author = '';
        var videoId = '';
        var p = playerEl();
        if (p && typeof p.getVideoData === 'function') {
            try {
                var vd = p.getVideoData();
                if (vd && vd.title) title = String(vd.title);
                if (vd && vd.author) author = String(vd.author);
                if (vd && vd.video_id) videoId = String(vd.video_id);
            } catch (_) {}
        }
        if (!title) {
            var el = document.querySelector('.WVWtef') ||
                document.querySelector('ytlr-video-title yt-formatted-string') ||
                document.querySelector('h1 yt-formatted-string') ||
                document.querySelector('.ytp-title-link');
            if (el && el.textContent) title = String(el.textContent);
        }
        if (!title && document.title) {
            var dt = String(document.title).replace(/\s*-\s*YouTube(\s*TV)?$/i, '').trim();
            if (dt && !/^YouTube(\s*TV)?$/i.test(dt)) title = dt;
        }
        return {
            title: String(title || '').replace(/\s+/g, ' ').trim(),
            author: String(author || '').replace(/\s+/g, ' ').trim(),
            videoId: videoId
        };
    }
    function currentVideoTitle() {
        return currentVideoInfo().title;
    }
    function cleanSongPart(t) {
        return String(t || '')
            .replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, ' ')
            .replace(/\b(official|video|music|musik|lyrics?|lirik|karaoke|instrumental|hd|hq|4k|8k|mv|pv|audio|version|versi|cover|live|remaster(ed)?|clip|klip|akustik|acoustic|koplo|dangdut|campursari|remix|slow|viral|tiktok|terbaru|full|album|channel|tv|pro|records?|entertainment|production|studio|visualizer|perform(ance)?|session|stage|ft|feat|featuring|with|prod|by|om\s+adella|new\s+pallapa|monata|ageng\s+music)\b\.?/gi, ' ')
            .replace(/\b(at|di)\s+[A-Za-z0-9\s]{2,25}$/i, ' ')
            .replace(/\b20\d{2}\b/g, ' ')
            .replace(/["'“”‘’*#~]+/g, ' ')
            .replace(/^[\s\-–—|:•\/]+|[\s\-–—|:•\/]+$/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }
    function cleanSongTitle(t) {
        return cleanSongPart(String(t || '').replace(/[|•–—]/g, ' ').replace(/\s+[-:]\s+/g, ' '));
    }
    function buildLyricQueries(rawTitle, rawAuthor) {
        var queries = [];
        var seen = {};
        function add(s) {
            var q = String(s || '').replace(/\s+/g, ' ').trim();
            if (q.length < 2) return;
            var key = q.toLowerCase();
            if (seen[key]) return;
            seen[key] = true;
            queries.push(q);
        }
        var stripped = String(rawTitle || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
        var partsRaw = stripped.split(/\s*(?:[|•–—:]|\s-\s|\s\/\s)\s*/);
        var parts = [];
        for (var i = 0; i < partsRaw.length; i++) {
            var cp = cleanSongPart(partsRaw[i]);
            if (cp && cp.length >= 2) parts.push(cp);
        }
        add(cleanSongTitle(rawTitle));
        if (parts.length >= 2) {
            add(parts[0] + ' ' + parts[1]);
            add(parts[1] + ' ' + parts[0]);
            add(parts[1]);
            add(parts[0]);
        } else if (parts.length === 1) {
            add(parts[0]);
        }
        var ch = cleanSongPart(rawAuthor);
        if (
            ch && ch.length >= 2 && ch.length <= 24 && parts.length >= 1 &&
            ch.toLowerCase() !== parts[0].toLowerCase() &&
            (!parts[1] || ch.toLowerCase() !== parts[1].toLowerCase())
        ) {
            add(parts[0] + ' ' + ch);
        }
        return queries.slice(0, 5);
    }
    function scheduleKaraokeRetry(vid, msg) {
        if (karaokeVideoId() !== vid || !karaokeEnabled()) return;
        karaokeAttempts++;
        if (karaokeAttempts <= LRC_MAX_RETRIES) {
            var wait = LRC_RETRY_DELAYS[Math.min(karaokeAttempts - 1, LRC_RETRY_DELAYS.length - 1)];
            karaokeState = 'error';
            karaokeRetryAt = Date.now() + wait;
            karaokeMsg = msg + t('toastLrcRetry');
            renderKaraoke(karaokeMsg);
        } else {
            karaokeState = 'empty';
            karaokeRetryAt = 0;
            karaokeMsg = msg;
            renderKaraoke(karaokeMsg);
        }
    }
    function scheduleLyrics(forceNow) {
        var vid = karaokeVideoId();
        if (!vid || !karaokeEnabled()) return;
        if (vid !== karaokeVid) {
            cancelKaraokeWork();
            if (karaokeLastVid !== vid) {
                karaokeVidChangedAt = Date.now();
            }
            karaokeVid = vid;
            karaokeLines = [];
            karaokeIndex = -1;
            karaokePlain = false;
            karaokeState = 'idle';
            karaokeAttempts = 0;
            karaokeRetryAt = 0;
            karaokeMsg = t('toastLrcSearching');
            renderKaraoke(karaokeMsg);
        }
        if (karaokeState === 'loaded' || karaokeState === 'empty' || karaokeState === 'loading' || karaokeState === 'pending') {
            return;
        }
        if (!forceNow && karaokeState === 'error' && Date.now() < karaokeRetryAt) {
            return;
        }
        var reqId = ++karaokeReqId;
        karaokeState = 'pending';
        var delay = forceNow ? 150 : (karaokeAttempts > 0 ? 500 : 1200);
        karaokeTimer = setTimeout(function () {
            karaokeTimer = null;
            if (reqId !== karaokeReqId || karaokeVideoId() !== vid || !karaokeEnabled()) return;
            var info = currentVideoInfo();
            var vMeta = document.querySelector('video');
            var hasDur = !!(vMeta && isFinite(vMeta.duration) && vMeta.duration > 0);
            var sinceChange = Date.now() - karaokeVidChangedAt;
            var titleStale = (
                karaokeLastVid &&
                karaokeLastVid !== vid &&
                info.title &&
                info.title === karaokeLastTitle &&
                (!info.videoId || info.videoId !== vid) &&
                sinceChange < 4500
            );
            var metaPending = (
                !forceNow &&
                sinceChange < 4500 &&
                (!info.author || !hasDur) &&
                karaokeAttempts < 2
            );
            if (!info.title || titleStale || metaPending) {
                karaokeState = 'idle';
                scheduleKaraokeRetry(vid, metaPending ? t('toastLrcSearching') : t('toastLrcNoTitle'));
                return;
            }
            karaokeLastVid = vid;
            karaokeLastTitle = info.title;
            fetchLyrics(vid, info, reqId);
        }, delay);
    }
    function normTokens(s) {
        var clean = String(s || '').toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').trim();
        if (!clean) return [];
        var raw = clean.split(/\s+/);
        var out = [];
        for (var i = 0; i < raw.length; i++) {
            var w = raw[i];
            if (w.length < 2) continue;
            if (w === 'the' || w === 'and' || w === 'dan' || w === 'yang' || w === 'feat' || w === 'ft' || w === 'official' || w === 'video' || w === 'music' || w === 'audio' || w === 'lyrics' || w === 'lirik') continue;
            out.push(w);
        }
        return out;
    }

    function scoreLyricCandidate(item, rawTitle, rawAuthor, dur) {
        var track = String(item.trackName || item.name || '').trim();
        var artist = String(item.artistName || '').trim();
        if (!track) return -1;

        var titleLow = String(rawTitle || '').toLowerCase().replace(/[^a-z0-9\s]+/g, ' ');
        var authorLow = String(rawAuthor || '').toLowerCase().replace(/[^a-z0-9\s]+/g, ' ');
        var trackLow = track.toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').trim();
        var haystack = titleLow + ' ' + authorLow;

        var trackTokens = normTokens(track);
        var matchedTrack = 0;
        for (var i = 0; i < trackTokens.length; i++) {
            if (titleLow.indexOf(trackTokens[i]) >= 0) matchedTrack++;
        }
        var coverage = trackTokens.length ? (matchedTrack / trackTokens.length) : (titleLow.indexOf(trackLow) >= 0 ? 1 : 0);

        // Tolak keras jika judul lagu tidak cocok dengan judul video (hindari lirik ngawur)
        var exactInTitle = trackLow.length >= 3 && titleLow.indexOf(trackLow) >= 0;
        if (!exactInTitle && coverage < 0.6) return -1;

        var artistTokens = normTokens(artist);
        var artistHit = false;
        for (var j = 0; j < artistTokens.length; j++) {
            if (haystack.indexOf(artistTokens[j]) >= 0) {
                artistHit = true;
                break;
            }
        }

        // Cek selisih durasi (maksimal 25 detik atau 25% dari durasi video)
        var d = Number(item.duration) || 0;
        var diff = dur && d ? Math.abs(d - dur) : 999;
        var maxDiff = dur > 0 ? Math.max(25, dur * 0.25) : 9999;
        if (dur > 0 && d > 0 && diff > maxDiff) return -1;

        var score = 0;
        if (exactInTitle) score += 50;
        score += Math.round(coverage * 40);
        if (artistHit) score += 35;
        if (dur > 0 && d > 0) {
            if (diff <= 5) score += 30;
            else if (diff <= 15) score += 15;
            else score += 5;
        }
        return score;
    }

    function pickBestLyric(list, dur, rawTitle, rawAuthor) {
        var best = null;
        var bestScore = -1;
        var bestPlain = null;
        var bestPlainScore = -1;
        if (Array.isArray(list)) {
            for (var i = 0; i < list.length; i++) {
                var item = list[i];
                if (!item) continue;
                var sc = scoreLyricCandidate(item, rawTitle, rawAuthor, dur);
                if (sc < 45) continue;
                if (item.syncedLyrics) {
                    var parsed = parseLrc(item.syncedLyrics);
                    if (parsed.length && sc > bestScore) {
                        best = { item: item, parsed: parsed };
                        bestScore = sc;
                        continue;
                    }
                }
                if (item.plainLyrics && String(item.plainLyrics).trim() && sc > bestPlainScore) {
                    bestPlain = item;
                    bestPlainScore = sc;
                }
            }
        }
        return { synced: best, plain: bestPlain };
    }
    function applyPlainLyrics(item) {
        var rawRows = String(item.plainLyrics).split('\n');
        var plainArr = [];
        for (var j = 0; j < rawRows.length; j++) {
            var line = rawRows[j].trim();
            if (line) plainArr.push({ t: j, text: line });
        }
        if (!plainArr.length) return false;
        karaokePlain = true;
        karaokeLines = plainArr;
        karaokeIndex = 0;
        karaokeState = 'loaded';
        karaokeAttempts = 0;
        karaokeRetryAt = 0;
        karaokeMsg = '';
        renderKaraoke('');
        return true;
    }
    function fetchJsonWithTimeout(url, timeoutMs, reqId) {
        var ctrl = null;
        if (typeof AbortController === 'function') {
            try { ctrl = new AbortController(); } catch (_) { ctrl = null; }
        }
        if (karaokeAbort) {
            try { karaokeAbort.abort(); } catch (_) {}
        }
        karaokeAbort = ctrl;
        var opts = ctrl ? { signal: ctrl.signal } : undefined;
        return new Promise(function (resolve, reject) {
            var settled = false;
            var timer = setTimeout(function () {
                if (settled) return;
                settled = true;
                if (ctrl) { try { ctrl.abort(); } catch (_) {} }
                if (karaokeAbort === ctrl) karaokeAbort = null;
                reject(new Error('timeout'));
            }, timeoutMs);
            fetch(url, opts).then(function (r) {
                if (settled) return;
                if (r.status === 429 || r.status >= 500) {
                    settled = true;
                    clearTimeout(timer);
                    if (karaokeAbort === ctrl) karaokeAbort = null;
                    var err = new Error('http_' + r.status);
                    err.retryable = true;
                    reject(err);
                    return;
                }
                if (!r.ok) {
                    settled = true;
                    clearTimeout(timer);
                    if (karaokeAbort === ctrl) karaokeAbort = null;
                    resolve([]);
                    return;
                }
                return r.json().then(function (data) {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    if (karaokeAbort === ctrl) karaokeAbort = null;
                    resolve(data);
                }, function (parseErr) {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    if (karaokeAbort === ctrl) karaokeAbort = null;
                    reject(parseErr);
                });
            }, function (netErr) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (karaokeAbort === ctrl) karaokeAbort = null;
                if (reqId !== karaokeReqId) {
                    reject(new Error('stale'));
                    return;
                }
                netErr = netErr || new Error('network');
                netErr.retryable = true;
                reject(netErr);
            });
        });
    }
    function fetchLyrics(vid, infoArg, reqId) {
        var info = infoArg || currentVideoInfo();
        if (!info.title) {
            scheduleKaraokeRetry(vid, t('toastLrcNoTitle'));
            return;
        }
        var queries = buildLyricQueries(info.title, info.author);
        if (!queries.length) {
            scheduleKaraokeRetry(vid, t('toastLrcNoTitle'));
            return;
        }
        karaokeState = 'loading';
        var vEl = document.querySelector('video');
        var dur = vEl && isFinite(vEl.duration) && vEl.duration > 0 ? vEl.duration : 0;
        var fallbackPlain = null;
        var hadRetryableErr = false;
        var qIdx = 0;

        function isStale() {
            return reqId !== karaokeReqId || karaokeVideoId() !== vid || !karaokeEnabled();
        }
        function finishAllQueries() {
            if (isStale()) return;
            if (fallbackPlain && applyPlainLyrics(fallbackPlain)) return;
            if (hadRetryableErr) {
                scheduleKaraokeRetry(vid, t('toastLrcFail'));
            } else if (karaokeAttempts === 0 && karaokeVidChangedAt > 0 && (Date.now() - karaokeVidChangedAt) < 12000) {
                karaokePlain = false;
                karaokeAttempts = 1;
                karaokeState = 'error';
                karaokeRetryAt = Date.now() + 2600;
                karaokeMsg = t('toastLrcSearching');
                renderKaraoke(karaokeMsg);
            } else {
                karaokePlain = false;
                karaokeState = 'empty';
                karaokeRetryAt = 0;
                karaokeMsg = t('toastLrcNotFound');
                renderKaraoke(karaokeMsg);
            }
        }
        function tryNext() {
            if (isStale()) return;
            if (qIdx >= queries.length) {
                finishAllQueries();
                return;
            }
            var q = queries[qIdx++];
            fetchJsonWithTimeout(LRC_API + encodeURIComponent(q), LRC_FETCH_TIMEOUT_MS, reqId).then(function (list) {
                if (isStale()) return;
                var res = pickBestLyric(list, dur, info.title, info.author);
                if (res.synced && res.synced.parsed.length) {
                    karaokePlain = false;
                    karaokeLines = res.synced.parsed;
                    karaokeIndex = -1;
                    karaokeState = 'loaded';
                    karaokeAttempts = 0;
                    karaokeRetryAt = 0;
                    karaokeMsg = '';
                    renderKaraoke('');
                    return;
                }
                if (res.plain && !fallbackPlain) fallbackPlain = res.plain;
                tryNext();
            }).catch(function (err) {
                if (isStale()) return;
                if (err && err.message === 'stale') return;
                hadRetryableErr = true;
                tryNext();
            });
        }
        tryNext();
    }
    function parseLrc(text) {
        var out = [];
        var rows = String(text || '').split('\n');
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            var times = [];
            var re = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
            var m;
            while ((m = re.exec(row))) {
                var frac = m[3] ? parseInt((m[3] + '00').slice(0, 3), 10) : 0;
                times.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac / 1000);
            }
            var txt = row.replace(/\[[^\]]*\]/g, '').trim();
            if (!txt) continue;
            for (var j = 0; j < times.length; j++) out.push({ t: times[j], text: txt });
        }
        out.sort(function (a, b) { return a.t - b.t; });
        return out;
    }
    function ensureKaraoke() {
        var el = document.getElementById(KARAOKE_ID);
        if (el) return el;
        el = document.createElement('div');
        el.id = KARAOKE_ID;
        var sz = lyricsSize();
        el.className = sz === 'md' ? '' : ('yk-' + sz);
        (document.body || document.documentElement).appendChild(el);
        return el;
    }
    function removeKaraoke() {
        var el = document.getElementById(KARAOKE_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    function renderKaraoke(msg) {
        if (!karaokeEnabled()) {
            removeKaraoke();
            return;
        }
        var el = ensureKaraoke();
        el.textContent = '';
        if (msg) {
            var m = document.createElement('div');
            m.className = 'yk-cur';
            m.textContent = msg;
            el.appendChild(m);
            return;
        }
        var cur = karaokeLines[karaokeIndex];
        var next = karaokeLines[karaokeIndex + 1];
        var a = document.createElement('div');
        a.className = 'yk-cur';
        a.textContent = cur ? cur.text : '';
        var b = document.createElement('div');
        b.className = 'yk-next';
        b.textContent = next ? next.text : '';
        el.appendChild(a);
        el.appendChild(b);
    }
    function lrcOffsets() {
        try {
            var o = JSON.parse(storageGet('ytmod_lrc_offsets') || '{}');
            return o && typeof o === 'object' ? o : {};
        } catch (_) {
            return {};
        }
    }
    function lrcOffset(vid) {
        if (!vid) return 0;
        var v = Number(lrcOffsets()[vid]);
        return isFinite(v) ? v : 0;
    }
    function adjustLrcOffset(dir) {
        var vid = karaokeVideoId() || karaokeVid;
        if (!vid) return;
        var v = lrcOffset(vid) + (dir >= 0 ? 0.5 : -0.5);
        if (v < -5) v = -5;
        if (v > 5) v = 5;
        var o = lrcOffsets();
        o[vid] = Math.round(v * 10) / 10;
        storageSet('ytmod_lrc_offsets', JSON.stringify(o));
    }
    function offsetLabel() {
        var o = lrcOffset(karaokeVideoId() || karaokeVid || '');
        return (o > 0 ? '+' : '') + o.toFixed(1) + ' ' + t('seconds');
    }

    function karaokeTick() {
        if (!karaokeEnabled()) {
            if (document.getElementById(KARAOKE_ID)) removeKaraoke();
            return;
        }
        var watching = document.body && document.body.classList && document.body.classList.contains('WEB_PAGE_TYPE_WATCH');
        if (!watching) {
            if (karaokeVid || karaokeState !== 'idle') resetKaraokeState(true);
            removeKaraoke();
            return;
        }
        scheduleLyrics(false);
        var elExists = !!document.getElementById(KARAOKE_ID);
        if (karaokeState !== 'loaded') {
            if (karaokeMsg && !elExists) renderKaraoke(karaokeMsg);
            return;
        }
        var v = document.querySelector('video');
        if (!v || !isFinite(v.currentTime) || !karaokeLines.length) return;
        var idx = -1;
        if (karaokePlain) {
            if (isFinite(v.duration) && v.duration > 0) {
                var plainSpd = plainLrcSpeedMult();
                var ratio = Math.max(0, Math.min(0.9999, (v.currentTime / v.duration) * plainSpd));
                idx = Math.floor(ratio * karaokeLines.length);
            } else {
                idx = 0;
            }
        } else {
            // Positive offset delays the lyrics (useful when they run too early).
            var now = Math.max(0, v.currentTime - lrcOffset(karaokeVideoId() || karaokeVid));
            for (var i = 0; i < karaokeLines.length; i++) {
                if (now >= karaokeLines[i].t) idx = i;
                else break;
            }
        }
        if (idx !== karaokeIndex || !elExists) {
            karaokeIndex = idx;
            renderKaraoke('');
        }
    }
    __ytmodEvery('karaoke', karaokeTick, 250);

    /* ---------- mikrofon & hapus vokal ---------- */

    var MIC_KEY = 'ytmod_mic';
    var MIC_GAIN_KEY = 'ytmod_mic_gain';
    var MIC_ECHO_KEY = 'ytmod_mic_echo';
    var VOCAL_KEY = 'ytmod_vocal';
    var VOCAL_STRENGTH_KEY = 'ytmod_vocal_strength';
    var VOCAL_MODE_KEY = 'ytmod_vocal_mode';
    var MIC_GAINS = [0.3, 0.6, 1.0, 1.4];
    var VOCAL_STRENGTHS = [0.5, 0.75, 1.0];
    var VOCAL_MODES = ['balanced', 'aggressive', 'total'];
    var vocalErrorMsg = '';
    var vocalErrorEl = null;
    var audioCtx = null;
    var micStream = null;
    var micSource = null;
    var micGain = null;
    var micEchoNodes = [];
    function disconnectMicEcho() {
        for (var i = 0; i < micEchoNodes.length; i++) {
            try { micEchoNodes[i].disconnect(); } catch (_) {}
        }
        micEchoNodes = [];
    }
    function micEchoEnabled() {
        return storageGet(MIC_ECHO_KEY) === '1';
    }
    function routeMicOutput() {
        if (!micGain || !audioCtx) return;
        disconnectMicEcho();
        try { micGain.disconnect(); } catch (_) {}
        micGain.connect(audioCtx.destination);
        if (micEchoEnabled() && typeof audioCtx.createDelay === 'function') {
            var delay = audioCtx.createDelay(1.0);
            delay.delayTime.value = 0.18;
            var fb = audioCtx.createGain();
            fb.gain.value = 0.28;
            var wet = audioCtx.createGain();
            wet.gain.value = 0.35;
            micGain.connect(delay);
            delay.connect(fb);
            fb.connect(delay);
            delay.connect(wet);
            wet.connect(audioCtx.destination);
            micEchoNodes = [delay, fb, wet];
        }
    }
    function setMicEcho(on) {
        storageSet(MIC_ECHO_KEY, on ? '1' : '0');
        routeMicOutput();
    }
    function vocalStrength() {
        var raw = storageGet(VOCAL_STRENGTH_KEY);
        if (raw === null || raw === '') return 1.0;
        var v = parseFloat(raw);
        return isFinite(v) && v >= 0.5 && v <= 1 ? v : 1.0;
    }
    function cycleVocalStrength(dir) {
        var idx = VOCAL_STRENGTHS.indexOf(vocalStrength());
        if (idx < 0) idx = 2;
        var step = dir < 0 ? -1 : 1;
        storageSet(VOCAL_STRENGTH_KEY, String(VOCAL_STRENGTHS[(idx + step + VOCAL_STRENGTHS.length) % VOCAL_STRENGTHS.length]));
        if (vocalEnabled()) applyVocal();
    }
    function vocalMode() {
        var m = storageGet(VOCAL_MODE_KEY);
        return VOCAL_MODES.indexOf(m) >= 0 ? m : 'aggressive';
    }
    function vocalModeLabel() {
        var m = vocalMode();
        if (m === 'balanced') return t('vocalModeBalanced');
        if (m === 'total') return t('vocalModeTotal');
        return t('vocalModeAggressive');
    }
    function cycleVocalMode(dir) {
        var idx = VOCAL_MODES.indexOf(vocalMode());
        if (idx < 0) idx = 1;
        var step = dir < 0 ? -1 : 1;
        storageSet(VOCAL_MODE_KEY, VOCAL_MODES[(idx + step + VOCAL_MODES.length) % VOCAL_MODES.length]);
        if (vocalEnabled()) applyVocal();
    }
    var videoSource = null;
    var videoSourceEl = null;
    var outAnalyser = null;
    var vocalNodes = [];
    function disconnectVocalNodes() {
        for (var i = 0; i < vocalNodes.length; i++) {
            try { vocalNodes[i].disconnect(); } catch (_) {}
        }
        vocalNodes = [];
    }

    function micEnabled() {
        return storageGet(MIC_KEY) === '1';
    }
    function micGainValue() {
        var v = parseFloat(storageGet(MIC_GAIN_KEY));
        return isFinite(v) && v > 0 ? v : 0.6;
    }
    function vocalEnabled() {
        return storageGet(VOCAL_KEY) === '1';
    }
    function ensureAudio() {
        if (!audioCtx) {
            var AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            audioCtx = new AC();
        }
        if (audioCtx.state === 'suspended') {
            try { audioCtx.resume(); } catch (_) {}
        }
        return audioCtx;
    }
    function stopMic() {
        disconnectMicEcho();
        if (micGain) { try { micGain.disconnect(); } catch (_) {} micGain = null; }
        if (micSource) { try { micSource.disconnect(); } catch (_) {} micSource = null; }
        if (micStream) {
            try { micStream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (_) {}
            micStream = null;
        }
    }
    function startMic() {
        if (micStream) return;
        var md = navigator.mediaDevices;
        if (!md || !md.getUserMedia) {
            toast(t('toastMicUnavail'));
            storageSet(MIC_KEY, '0');
            return;
        }
        md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (stream) {
            var ctx = ensureAudio();
            if (!ctx || !micEnabled()) {
                stream.getTracks().forEach(function (tr) { tr.stop(); });
                return;
            }
            micStream = stream;
            micSource = ctx.createMediaStreamSource(stream);
            micGain = ctx.createGain();
            micGain.gain.value = micGainValue();
            micSource.connect(micGain);
            routeMicOutput();
        }).catch(function (e) {
            storageSet(MIC_KEY, '0');
            toast(t('toastMicFail') + (e && e.message ? e.message : e));
        });
    }
    function setMic(on) {
        storageSet(MIC_KEY, on ? '1' : '0');
        if (on) startMic();
        else stopMic();
    }
    function cycleMicGain(dir) {
        var idx = MIC_GAINS.indexOf(micGainValue());
        if (idx < 0) idx = 1;
        var step = dir < 0 ? -1 : 1;
        var next = MIC_GAINS[(idx + step + MIC_GAINS.length) % MIC_GAINS.length];
        storageSet(MIC_GAIN_KEY, String(next));
        if (micGain) micGain.gain.value = next;
    }
    function applyVocal() {
        var v = document.querySelector('video');
        if (!v) return;
        var ctx = ensureAudio();
        if (!ctx) {
            if (vocalEnabled() && vocalErrorEl !== v) {
                vocalErrorEl = v;
                vocalErrorMsg = 'AudioContext tidak didukung';
                toast(t('toastVocalNoCtx'));
            }
            return;
        }
        if (v !== videoSourceEl) {
            if (videoSource) { try { videoSource.disconnect(); } catch (_) {} }
            try {
                videoSource = ctx.createMediaElementSource(v);
                vocalErrorMsg = '';
                vocalErrorEl = null;
            } catch (e) {
                if (vocalEnabled() && vocalErrorEl !== v) {
                    vocalErrorEl = v;
                    vocalErrorMsg = e && e.message ? String(e.message) : 'source_error';
                    toast(t('toastVocalCors'));
                }
                return;
            }
            videoSourceEl = v;
        }
        if (!outAnalyser) {
            outAnalyser = ctx.createAnalyser();
            outAnalyser.fftSize = 256;
        }
        disconnectVocalNodes();
        try { videoSource.disconnect(); } catch (_) {}
        try { outAnalyser.disconnect(); } catch (_) {}
        if (vocalEnabled()) {
            // 24 dB/oct Mid/Side vocal cancellation with selectable modes:
            //  - balanced:   keep Mid < 250 Hz & > 4.2 kHz, cancel 250 Hz - 4.2 kHz
            //  - aggressive: keep Mid < 175 Hz & > 5.8 kHz, cancel 175 Hz - 5.8 kHz (default)
            //  - total:      pure Side (L-R) across almost full spectrum; keep sub-bass < 120 Hz only
            var mode = vocalMode();
            var strength = vocalStrength();
            var splitter = ctx.createChannelSplitter(2);
            var mergerOut = ctx.createChannelMerger(2);

            var midL = ctx.createGain(); midL.gain.value = 0.5;
            var midR = ctx.createGain(); midR.gain.value = 0.5;
            var midSum = ctx.createGain(); midSum.gain.value = 1;

            var sideL = ctx.createGain(); sideL.gain.value = 0.5;
            var sideR = ctx.createGain(); sideR.gain.value = -0.5;
            var sideSum = ctx.createGain(); sideSum.gain.value = 1;
            var sideInv = ctx.createGain(); sideInv.gain.value = -1;

            var lowFreq = mode === 'total' ? 120 : (mode === 'balanced' ? 250 : 175);
            var highFreq = mode === 'balanced' ? 4200 : 5800;

            // Cascaded 2-stage Butterworth filters (24 dB/oct) for tighter vocal band cut
            var lowKeep1 = ctx.createBiquadFilter();
            lowKeep1.type = 'lowpass';
            lowKeep1.frequency.value = lowFreq;
            lowKeep1.Q.value = 0.707;
            var lowKeep2 = ctx.createBiquadFilter();
            lowKeep2.type = 'lowpass';
            lowKeep2.frequency.value = lowFreq;
            lowKeep2.Q.value = 0.707;

            var midKeep = ctx.createGain(); midKeep.gain.value = 1;
            var midDry = ctx.createGain();
            midDry.gain.value = Math.max(0, Math.min(1, 1 - strength));

            var nodes = [splitter, mergerOut, midL, midR, midSum, sideL, sideR, sideSum, sideInv, lowKeep1, lowKeep2, midKeep, midDry];

            videoSource.connect(splitter);
            // Mid = 0.5 * (L + R)
            splitter.connect(midL, 0);
            splitter.connect(midR, 1);
            midL.connect(midSum);
            midR.connect(midSum);

            // Preserve bass/kick punch below vocal fundamental
            midSum.connect(lowKeep1);
            lowKeep1.connect(lowKeep2);
            lowKeep2.connect(midKeep);

            // Preserve high air/cymbals in balanced & aggressive modes (skipped in total)
            if (mode !== 'total') {
                var highKeep1 = ctx.createBiquadFilter();
                highKeep1.type = 'highpass';
                highKeep1.frequency.value = highFreq;
                highKeep1.Q.value = 0.707;
                var highKeep2 = ctx.createBiquadFilter();
                highKeep2.type = 'highpass';
                highKeep2.frequency.value = highFreq;
                highKeep2.Q.value = 0.707;
                midSum.connect(highKeep1);
                highKeep1.connect(highKeep2);
                highKeep2.connect(midKeep);
                nodes.push(highKeep1, highKeep2);
            }

            if (midDry.gain.value > 0.001) {
                midSum.connect(midDry);
                midDry.connect(midKeep);
            }

            // Side = 0.5 * (L - R)
            splitter.connect(sideL, 0);
            splitter.connect(sideR, 1);
            sideL.connect(sideSum);
            sideR.connect(sideSum);
            sideSum.connect(sideInv);

            // Reconstruct stereo: L = MidKeep + Side, R = MidKeep - Side
            midKeep.connect(mergerOut, 0, 0);
            midKeep.connect(mergerOut, 0, 1);
            sideSum.connect(mergerOut, 0, 0);
            sideInv.connect(mergerOut, 0, 1);

            // Gentle makeup gain + safety limiter so music stays full without clipping
            var makeup = ctx.createGain();
            makeup.gain.value = mode === 'total' ? 1.28 : (mode === 'aggressive' ? 1.18 : 1.08);
            mergerOut.connect(makeup);
            nodes.push(makeup);

            if (typeof ctx.createDynamicsCompressor === 'function') {
                var lim = ctx.createDynamicsCompressor();
                lim.threshold.value = -3;
                lim.knee.value = 6;
                lim.ratio.value = 8;
                lim.attack.value = 0.005;
                lim.release.value = 0.12;
                makeup.connect(lim);
                lim.connect(outAnalyser);
                nodes.push(lim);
            } else {
                makeup.connect(outAnalyser);
            }
            vocalNodes = nodes;
        } else {
            videoSource.connect(outAnalyser);
        }
        outAnalyser.connect(ctx.destination);
    }
    function setVocal(on) {
        storageSet(VOCAL_KEY, on ? '1' : '0');
        applyVocal();
    }
    __ytmodEvery('vocal', function () { if (vocalEnabled()) { var v = document.querySelector('video'); if (v && v !== videoSourceEl) applyVocal(); else if (audioCtx && audioCtx.state === 'suspended') { try { audioCtx.resume(); } catch (_) { __ytmodLog('vocal:resume', _); } } } }, 1000);

    /* ---------- settings menu ---------- */

    // TV settings UI: category sidebar on the left, cards with switches and
    // values on the right. Yellow opens it, arrows navigate, Back goes back.
    var MENU_ID = 'ytmod-tv-menu';
    var CLOCK_KEY = 'ytmod_clock_enabled';
    var LANG_KEY = 'ytmod_lang';
    var SPEED_KEY = 'ytmod_speed';
    var QUALITY_KEY = 'ytmod_quality';
    var AUTONAV_KEY = 'ytmod_autonav';
    var SLEEP_MIN_KEY = 'ytmod_sleep_min';
    var SLEEP_UNTIL_KEY = 'ytmod_sleep_until';
    var QUALITIES = ['auto', 'hd1080', 'hd720'];
    var SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
    var SLEEP_OPTIONS = [0, 15, 30, 60, 90];
    var DIM_LEVELS = [0, 40, 70, 90];
    function dimLevel() {
        var v = parseInt(storageGet(DIM_KEY), 10);
        return DIM_LEVELS.indexOf(v) >= 0 ? v : 0;
    }
    function applyDim() {
        var lv = dimLevel();
        var el = document.getElementById('ytmod-dim');
        if (lv <= 0) {
            if (el) el.style.opacity = '0';
            return;
        }
        if (!el) {
            el = document.createElement('div');
            el.id = 'ytmod-dim';
            (document.body || document.documentElement).appendChild(el);
        }
        el.style.opacity = String(lv / 100);
    }
    function cycleDim(dir) {
        var idx = DIM_LEVELS.indexOf(dimLevel());
        if (idx < 0) idx = 0;
        var step = dir < 0 ? -1 : 1;
        storageSet(DIM_KEY, String(DIM_LEVELS[(idx + step + DIM_LEVELS.length) % DIM_LEVELS.length]));
        applyDim();
    }
    applyDim();
    var CAT_LABEL = {
        id: {
            sponsor: 'Sponsor',
            selfpromo: 'Promosi sendiri',
            interaction: 'Minta interaksi',
            intro: 'Intro',
            outro: 'Outro',
            preview: 'Preview',
            music_offtopic: 'Musik non-topik',
            filler: 'Filler'
        },
        en: {
            sponsor: 'Sponsor',
            selfpromo: 'Self-promo',
            interaction: 'Interaction',
            intro: 'Intro',
            outro: 'Outro',
            preview: 'Preview',
            music_offtopic: 'Music non-topic',
            filler: 'Filler'
        },
        ms: {
            sponsor: 'Penaja',
            selfpromo: 'Promosi sendiri',
            interaction: 'Peringatan interaksi',
            intro: 'Intro',
            outro: 'Outro',
            preview: 'Pratonton / ringkasan',
            music_offtopic: 'Muzik bukan topik',
            filler: 'Pengisi'
        },
        es: {
            sponsor: 'Patrocinador',
            selfpromo: 'Autopromoci\u00f3n',
            interaction: 'Interacci\u00f3n',
            intro: 'Intro',
            outro: 'Outro',
            preview: 'Avance / resumen',
            music_offtopic: 'M\u00fasica fuera de tema',
            filler: 'Relleno'
        },
        ja: {
            sponsor: '\u30b9\u30dd\u30f3\u30b5\u30fc',
            selfpromo: '\u81ea\u5df1\u5ba3\u4f1d',
            interaction: '\u304a\u9858\u3044',
            intro: '\u30a4\u30f3\u30c8\u30ed',
            outro: '\u30a2\u30a6\u30c8\u30ed',
            preview: '\u30d7\u30ec\u30d3\u30e5\u30fc',
            music_offtopic: '\u975e\u97f3\u697d\u30d1\u30fc\u30c8',
            filler: '\u96d1\u8ac7'
        },
        ar: {
            sponsor: '\u0625\u0639\u0644\u0627\u0646 \u0631\u0627\u0639\u064d',
            selfpromo: '\u062a\u0631\u0648\u064a\u062c \u0630\u0627\u062a\u064a',
            interaction: '\u062a\u0630\u0643\u064a\u0631 \u0628\u0627\u0644\u062a\u0641\u0627\u0639\u0644',
            intro: '\u0645\u0642\u062f\u0645\u0629',
            outro: '\u062e\u0627\u062a\u0645\u0629',
            preview: '\u0645\u0639\u0627\u064a\u0646\u0629',
            music_offtopic: '\u062c\u0632\u0621 \u063a\u064a\u0631 \u0645\u0648\u0633\u064a\u0642\u064a',
            filler: '\u062d\u0634\u0648 / \u0643\u0644\u0627\u0645 \u062c\u0627\u0646\u0628\u064a'
        }
    };
    var STR = {
        id: {
            title: 'Pengaturan YouTube Mod',
            titleMod: 'Pengaturan Mod',
            activeFeatures: 'fitur aktif',
            tabBlock: 'Pemblokiran',
            tabPlay: 'Pemutaran',
            tabKaraoke: 'Karaoke',
            tabLook: 'Tampilan',
            tabShorts: 'Shorts',
            tabSystem: 'Sistem',
            menuTextSize: 'Ukuran teks menu',
            menuTextSizeSub: 'Ukuran tulisan di panel menu mod',
            menuTextSm: 'Kecil',
            menuTextMd: 'Sedang',
            menuTextLg: 'Besar',
            menuBg: 'Transparansi menu',
            menuBgSub: 'Ubah latar belakang panel mod (Glass / Solid / Gelap Pekat)',
            menuBgGlass: 'Glass',
            menuBgSolid: 'Solid',
            menuBgOpaque: 'Gelap Pekat',
            fadeFx: 'Efek fade halus',
            fadeFxSub: 'Transisi lembut saat menu dan toast muncul/hilang',
            hideShop: 'Sembunyikan belanja / produk',
            hideShopSub: 'Bersihkan overlay kartu belanja & link produk di video',
            hideWatermark: 'Sembunyikan watermark channel',
            hideWatermarkSub: 'Hilangkan logo kecil / subscribe di pojok video',
            hideSuper: 'Sembunyikan Super Thanks / Gift',
            hideSuperSub: 'Bersihkan tombol donasi & Super Chat di layar putar',
            audioOnly: 'Mode Audio Only (Layar Hitam)',
            audioOnlySub: 'Matikan tampilan video saat dengar musik (Tombol 0)',
            audioOnlyHint: 'Audio Only \u2022 Tekan 0 / OK / Kembali untuk nyalakan layar',
            miniProg: 'Mini progress bar + SponsorBlock',
            miniProgSub: 'Garis tipis 2px di bawah layar dengan penanda segmen',
            cleanWatch: 'Mode Bioskop (Clean Watch)',
            cleanWatchSub: 'Sembunyikan overlay judul, kartu info & chat live',
            menuAccent: 'Warna aksen menu',
            menuAccentSub: 'Warna indikator tab aktif & tombol toggle',
            accentRed: 'Merah',
            accentWhite: 'Putih',
            accentBlue: 'Biru',
            accentGreen: 'Hijau',
            accentAmber: 'Amber',
            plainLrcSpeed: 'Kecepatan gulir lirik polos',
            plainLrcSpeedSub: 'Untuk lirik LRCLIB tanpa timestamp',
            spdSlow: 'Lambat',
            spdNormal: 'Normal',
            spdFast: 'Cepat',
            perfMode: 'Mode performa',
            perfModeSub: 'Interval pengecekan untuk TV lama vs baru',
            perfEco: 'Hemat Daya',
            perfFast: 'Responsif',
            memClean: 'Mode hemat memori',
            memCleanSub: 'Bersihkan elemen tersembunyi & cache DOM berkala (Tizen 5.0+)',
            memCleanRun: 'Bersihkan memori sekarang',
            memCleanRunSub: 'Kosongkan cache gambar & memori sementara',
            diagLog: 'Log Diagnostik',
            diagLogSub: 'Tampilkan error scheduler/runtime terbaru',
            diagLogEmpty: 'Tidak ada error tercatat.',
            diagLogClear: 'Hapus Log Diagnostik',
            diagLogClearSub: 'Kosongkan memori log error',
            diagLogCleared: 'Log diagnostik dikosongkan.',
            coffee: 'Traktir Kopi',
            coffeeSub: 'Tampilkan QR dukungan Buy Me a Coffee',
            coffeeHint: 'Scan QR dengan ponsel \u2022 Tekan OK / Kembali untuk menutup',
            coffeeErr: 'Gagal memuat QR. Periksa koneksi internet TV.',
            memCleanedToast: 'Cache memori dibersihkan',
            checkUpdate: 'Cek versi terbaru',
            checkUpdateSub: 'Periksa rilis terbaru di GitHub arifstia/youtube-mod-rust',
            updateChecking: 'Memeriksa pembaruan...',
            updateAvail: 'Update tersedia: v{ver} (terpasang v{cur})',
            updateLatest: 'Sudah versi terbaru (v{cur})',
            updateFail: 'Gagal memeriksa pembaruan',
            shortsShow: 'Tampilkan Shorts',
            shortsShowSub: 'Otomatis memuat ulang aplikasi saat diubah',
            shortsAdBlock: 'Blokir iklan Shorts',
            shortsAdBlockSub: 'Lewati otomatis iklan Bersponsor di dalam Shorts',
            shortsShownToast: 'Shorts aktif — memuat ulang...',
            shortsHiddenToast: 'Shorts disembunyikan — memuat ulang...',
            shortsAdSkipped: 'Iklan Shorts dilewati',
            hint: 'Panah: pilih tab/opsi  \u2022  OK: buka/ubah  \u2022  Kembali: kembali',
            hintBack: 'OK: ubah  \u00b7  Kembali: menu utama',
            adBlock: 'Blokir iklan',
            adBlockSub: 'Lewati iklan video dan banner',
            sponsor: 'Lewati segmen sponsor',
            sbSub: 'Loncati promosi di dalam video',
            categories: 'Kategori',
            catSub: 'kategori aktif',
            segmentsNow: 'Segmen aktif',
            category: 'Kategori: ',
            back: 'Kembali',
            clock: 'Jam digital',
            clockSub: 'Jam di pojok kanan atas',
            karaoke: 'Mode karaoke',
            karaokeSub: 'Tampilkan lirik tersinkron',
            sync: 'Sinkron lirik',
            syncSub: 'Geser lirik karaoke (per video)',
            seconds: 'dtk',
            mic: 'Mikrofon',
            micSub: 'Suara mikrofon ke speaker TV',
            micVol: 'Volume mikrofon',
            micVolSub: 'Volume suara mikrofon',
            micEcho: 'Gema mikrofon',
            micEchoSub: 'Tambahkan efek echo tipis pada mic',
            vocal: 'Hapus vokal',
            vocalSub: 'Buang vokal tengah lagu',
            vocalStr: 'Kekuatan vokal',
            vocalStrSub: 'Tingkat peredaman vokal tengah',
            vocalMode: 'Mode hapus vokal',
            vocalModeSub: 'Seimbang, Agresif, atau Total (L-R)',
            vocalModeBalanced: 'Seimbang',
            vocalModeAggressive: 'Agresif',
            vocalModeTotal: 'Total',
            lrcRetry: 'Muat ulang lirik (1)',
            lrcRetrySub: 'Cari ulang lirik video saat ini · pintasan tombol 1',
            lrcSize: 'Ukuran lirik',
            lrcSizeSub: 'Ukuran teks lirik karaoke',
            sizeSmall: 'Kecil',
            sizeMedium: 'Sedang',
            sizeLarge: 'Besar',
            dim: 'Layar redup',
            dimSub: 'Gelapkan video (aman untuk OLED)',
            auto: 'Otomatis',
            quality: 'Kualitas video',
            qualitySub: 'Kunci resolusi stream',
            subtitles: 'Subtitle',
            subsSub: 'Teks subtitle video',
            subsUnavailable: 'Subtitle tidak tersedia di video ini',
            autoplay: 'Autoplay berikutnya',
            autoplaySub: 'Putar video berikutnya otomatis',
            speed: 'Kecepatan putar',
            speedSub: 'Kecepatan putar video',
            sleep: 'Sleep timer',
            sleepSub: 'Jeda otomatis setelah durasi',
            language: 'Bahasa',
            thumbQuality: 'Kualitas thumbnail',
            thumbQualitySub: 'Resolusi gambar video',
            langSub: 'Bahasa menu pengaturan',
            reset: 'Reset pengaturan',
            resetSub: 'Hapus semua pengaturan mod',
            resetConfirm: 'Tekan OK lagi dalam 5 detik untuk mereset semua pengaturan',
            close: 'Tutup',
            closeSub: 'Tutup menu dan kembali ke video',
            openShorts: 'Buka Shorts (Uji)',
            openShortsSub: 'Navigasi langsung ke #/shorts',
            shortsDiag: 'Info Diagnostik',
            shortsOpening: 'Membuka #/shorts...',
            shortsFailed: 'Gagal membuka #/shorts',
            on: 'AKTIF',
            off: 'MATI',
            segments: 'segmen',
            minutes: 'mnt',
            resetDone: 'Pengaturan direset',
            sleepDone: 'Sleep timer: video dijeda',
            modSummary: 'Buka menu pengaturan YouTube Mod',
            toastSbSegs: 'SponsorBlock: {n} segmen',
            toastSbSkip: 'Lewati {cat} ({sec} dtk) \u00b7 Rewind: batal',
            toastSbOn: 'SponsorBlock: AKTIF',
            toastSbOff: 'SponsorBlock: MATI',
            toastSbUndo: 'Batal lewati {cat}',
            toastReload: 'Memuat ulang...',
            toastClockOn: 'Jam: AKTIF',
            toastClockOff: 'Jam: MATI',
            toastLrcReload: 'Memuat ulang lirik...',
            toastLrcSearching: 'Mencari lirik...',
            toastLrcNotFound: 'Lirik tidak ditemukan',
            toastLrcNoTitle: 'Judul video belum terbaca',
            toastLrcFail: 'Gagal memuat lirik',
            toastLrcRetry: ' (mencoba ulang...)',
            toastMicUnavail: 'Mikrofon tidak tersedia',
            toastMicFail: 'Mikrofon gagal: ',
            toastVocalNoCtx: 'Hapus vokal gagal: AudioContext tidak tersedia',
            toastVocalCors: 'Hapus vokal gagal pada video ini (CORS/stream)'
        },
        en: {
            title: 'YouTube mod settings',
            titleMod: 'Mod Settings',
            activeFeatures: 'active features',
            tabBlock: 'Blocking',
            tabPlay: 'Playback',
            tabKaraoke: 'Karaoke',
            tabLook: 'Appearance',
            tabShorts: 'Shorts',
            tabSystem: 'System',
            menuTextSize: 'Menu text size',
            menuTextSizeSub: 'Font size inside the mod menu',
            menuTextSm: 'Small',
            menuTextMd: 'Medium',
            menuTextLg: 'Large',
            menuBg: 'Menu transparency',
            menuBgSub: 'Change mod panel background (Glass / Solid / Pitch Dark)',
            menuBgGlass: 'Glass',
            menuBgSolid: 'Solid',
            menuBgOpaque: 'Pitch Dark',
            fadeFx: 'Smooth fade effects',
            fadeFxSub: 'Soft transitions when opening/closing menu and toasts',
            hideShop: 'Hide shopping / product cards',
            hideShopSub: 'Remove shopping overlays & product badges in video',
            hideWatermark: 'Hide channel watermark',
            hideWatermarkSub: 'Remove small logo / subscribe badge in corner',
            hideSuper: 'Hide Super Thanks / Gift',
            hideSuperSub: 'Clean up donation & Super Chat buttons',
            audioOnly: 'Audio Only Mode (Black Screen)',
            audioOnlySub: 'Blank the screen while audio keeps playing (Key 0)',
            audioOnlyHint: 'Audio Only \u2022 Press 0 / OK / Back to wake screen',
            miniProg: 'Mini progress bar + SponsorBlock',
            miniProgSub: 'Thin 2px bottom bar with segment markers',
            cleanWatch: 'Cinema Mode (Clean Watch)',
            cleanWatchSub: 'Hide title overlay, info cards & live chat',
            menuAccent: 'Menu accent color',
            menuAccentSub: 'Color for active tab indicator & toggles',
            accentRed: 'Red',
            accentWhite: 'White',
            accentBlue: 'Blue',
            accentGreen: 'Green',
            accentAmber: 'Amber',
            plainLrcSpeed: 'Plain lyrics scroll speed',
            plainLrcSpeedSub: 'For LRCLIB lyrics without timestamps',
            spdSlow: 'Slow',
            spdNormal: 'Normal',
            spdFast: 'Fast',
            perfMode: 'Performance mode',
            perfModeSub: 'Polling interval for older vs newer TVs',
            perfEco: 'Eco Power',
            perfFast: 'Responsive',
            memClean: 'Memory saver mode',
            memCleanSub: 'Periodically clean hidden DOM nodes & cache (Tizen 5.0+)',
            memCleanRun: 'Clean memory now',
            memCleanRunSub: 'Flush image cache & temp memory',
            diagLog: 'Diagnostic Log',
            diagLogSub: 'Show latest scheduler/runtime errors',
            diagLogEmpty: 'No errors recorded.',
            diagLogClear: 'Clear Diagnostic Log',
            diagLogClearSub: 'Reset in-memory error buffer',
            diagLogCleared: 'Diagnostic log cleared.',
            coffee: 'Buy Me a Coffee',
            coffeeSub: 'Show support QR code on screen',
            coffeeHint: 'Scan QR with phone \u2022 Press OK / Back to close',
            coffeeErr: 'Failed to load QR. Check TV internet connection.',
            memCleanedToast: 'Memory cache cleaned',
            checkUpdate: 'Check for updates',
            checkUpdateSub: 'Check latest release on GitHub arifstia/youtube-mod-rust',
            updateChecking: 'Checking for updates...',
            updateAvail: 'Update available: v{ver} (installed v{cur})',
            updateLatest: 'Already up to date (v{cur})',
            updateFail: 'Failed to check updates',
            shortsShow: 'Show Shorts',
            shortsShowSub: 'Automatically reloads the app when toggled',
            shortsAdBlock: 'Block Shorts ads',
            shortsAdBlockSub: 'Auto-skip Sponsored ads inside Shorts',
            shortsShownToast: 'Shorts enabled — reloading...',
            shortsHiddenToast: 'Shorts hidden — reloading...',
            shortsAdSkipped: 'Shorts ad skipped',
            hint: 'Arrows: select tab/option  \u2022  OK: open/change  \u2022  Back: back',
            hintBack: 'OK: change  \u00b7  Back: main menu',
            adBlock: 'Block ads',
            adBlockSub: 'Skip video ads and banners',
            sponsor: 'Skip sponsor segments',
            sbSub: 'Jump over promotions inside the video',
            categories: 'Categories',
            catSub: 'categories active',
            segmentsNow: 'Active segments',
            category: 'Category: ',
            back: 'Back',
            clock: 'Digital clock',
            clockSub: 'Clock in the top-right corner',
            karaoke: 'Karaoke mode',
            karaokeSub: 'Show synced lyrics',
            sync: 'Lyrics sync',
            syncSub: 'Nudge karaoke lyrics (per video)',
            seconds: 's',
            mic: 'Microphone',
            micSub: 'Mic audio to the TV speakers',
            micVol: 'Microphone volume',
            micVolSub: 'Microphone audio level',
            micEcho: 'Mic echo',
            micEchoSub: 'Add a subtle echo effect to the mic',
            vocal: 'Remove vocals',
            vocalSub: 'Strip the center vocal from the song',
            vocalStr: 'Vocal strength',
            vocalStrSub: 'Amount of center vocal reduction',
            vocalMode: 'Vocal cut mode',
            vocalModeSub: 'Balanced, Aggressive, or Total (L-R)',
            vocalModeBalanced: 'Balanced',
            vocalModeAggressive: 'Aggressive',
            vocalModeTotal: 'Total',
            lrcRetry: 'Reload lyrics (1)',
            lrcRetrySub: 'Re-fetch lyrics for current video · shortcut key 1',
            lrcSize: 'Lyrics size',
            lrcSizeSub: 'Karaoke lyrics text size',
            sizeSmall: 'Small',
            sizeMedium: 'Medium',
            sizeLarge: 'Large',
            dim: 'Dim screen',
            dimSub: 'Darken the video (OLED-friendly)',
            auto: 'Auto',
            quality: 'Video quality',
            qualitySub: 'Lock the stream resolution',
            subtitles: 'Subtitles',
            subsSub: 'Video subtitle text',
            subsUnavailable: 'No subtitles available for this video',
            autoplay: 'Autoplay next',
            autoplaySub: 'Play the next video automatically',
            speed: 'Playback speed',
            speedSub: 'Video playback speed',
            sleep: 'Sleep timer',
            sleepSub: 'Pause automatically after a delay',
            language: 'Language',
            thumbQuality: 'Thumbnail quality',
            thumbQualitySub: 'Video thumbnail resolution',
            langSub: 'Settings menu language',
            reset: 'Reset settings',
            resetSub: 'Clear every mod setting',
            resetConfirm: 'Press OK again within 5s to reset all settings',
            close: 'Close',
            closeSub: 'Close the menu and return to the video',
            openShorts: 'Open Shorts (Test)',
            openShortsSub: 'Navigate directly to #/shorts',
            shortsDiag: 'Diagnostics Info',
            shortsOpening: 'Opening #/shorts...',
            shortsFailed: 'Failed to open #/shorts',
            on: 'ON',
            off: 'OFF',
            segments: 'segments',
            minutes: 'min',
            resetDone: 'Settings reset',
            sleepDone: 'Sleep timer: video paused',
            modSummary: 'Open the YouTube Mod settings menu',
            toastSbSegs: 'SponsorBlock: {n} segments',
            toastSbSkip: 'Skipped {cat} ({sec}s) \u00b7 Rewind: undo',
            toastSbOn: 'SponsorBlock: ON',
            toastSbOff: 'SponsorBlock: OFF',
            toastSbUndo: 'Undo skip {cat}',
            toastReload: 'Reloading...',
            toastClockOn: 'Clock: ON',
            toastClockOff: 'Clock: OFF',
            toastLrcReload: 'Reloading lyrics...',
            toastLrcSearching: 'Searching lyrics...',
            toastLrcNotFound: 'Lyrics not found',
            toastLrcNoTitle: 'Video title not ready yet',
            toastLrcFail: 'Failed to load lyrics',
            toastLrcRetry: ' (retrying...)',
            toastMicUnavail: 'Microphone unavailable',
            toastMicFail: 'Microphone failed: ',
            toastVocalNoCtx: 'Vocal cut failed: AudioContext unavailable',
            toastVocalCors: 'Vocal cut failed on this video (CORS/stream)'
        },
        ms: {
            tabBlock: 'Sekat', tabPlay: 'Main', tabKaraoke: 'Karaoke', tabLook: 'Paparan', tabShorts: 'Shorts', tabSystem: 'Sistem',
            activeFeatures: 'ciri aktif',
            adBlock: 'Sekat iklan', adBlockSub: 'Langkau iklan video dan sepanduk',
            sponsor: 'Langkau segmen penaja', categories: 'Kategori SponsorBlock',
            hideShop: 'Sembunyikan Beli-belah', hideWatermark: 'Sembunyikan watermark saluran', hideSuper: 'Sembunyikan Super Thanks / Gift',
            audioOnly: 'Mod Audio Sahaja', miniProg: 'Bar kemajuan mini', cleanWatch: 'Mod Pawagam',
            menuAccent: 'Warna aksen menu', menuTextSize: 'Saiz teks menu', menuBg: 'Ketelusan menu',
            menuTextSm: 'Kecil', menuTextMd: 'Sederhana', menuTextLg: 'Besar',
            accentRed: 'Merah', accentWhite: 'Putih', accentBlue: 'Biru', accentGreen: 'Hijau', accentAmber: 'Amber',
            plainLrcSpeed: 'Kelajuan skrol lirik biasa', spdSlow: 'Perlahan', spdNormal: 'Normal', spdFast: 'Laju',
            perfMode: 'Mod prestasi', perfEco: 'Jimat Kuasa', perfFast: 'Responsif',
            clock: 'Jam digital', dim: 'Malapkan skrin', language: 'Bahasa', reset: 'Set semula', close: 'Tutup',
            hint: 'Anak panah: pilih tab/pilihan  \u2022  OK: buka/ubah  \u2022  Kembali: kembali',
            back: 'Kembali', off: 'MATI'
        },
        es: {
            tabBlock: 'Bloquear', tabPlay: 'Reproducir', tabKaraoke: 'Karaoke', tabLook: 'Aspecto', tabShorts: 'Shorts', tabSystem: 'Sistema',
            activeFeatures: 'funciones activas',
            adBlock: 'Bloquear anuncios', adBlockSub: 'Omitir anuncios y banners',
            sponsor: 'Omitir patrocinadores', categories: 'Categor\u00edas SponsorBlock',
            hideShop: 'Ocultar Tienda', hideWatermark: 'Ocultar marca de agua', hideSuper: 'Ocultar Super Thanks / Gift',
            audioOnly: 'Solo Audio (Pantalla Negra)', miniProg: 'Barra mini de progreso', cleanWatch: 'Modo Cine',
            menuAccent: 'Color de acento', menuTextSize: 'Tama\u00f1o de texto', menuBg: 'Transparencia del men\u00fa',
            menuTextSm: 'Peque\u00f1o', menuTextMd: 'Medio', menuTextLg: 'Grande',
            accentRed: 'Rojo', accentWhite: 'Blanco', accentBlue: 'Azul', accentGreen: 'Verde', accentAmber: '\u00c1mbar',
            plainLrcSpeed: 'Velocidad letras simples', spdSlow: 'Lento', spdNormal: 'Normal', spdFast: 'R\u00e1pido',
            perfMode: 'Modo rendimiento', perfEco: 'Ahorro', perfFast: 'Responsivo',
            clock: 'Reloj digital', dim: 'Atenuar pantalla', language: 'Idioma', reset: 'Restablecer', close: 'Cerrar',
            hint: 'Flechas: elegir  \u2022  OK: abrir/cambiar  \u2022  Atr\u00e1s: volver',
            back: 'Atr\u00e1s', off: 'OFF'
        },
        ja: {
            tabBlock: '\u30d6\u30ed\u30c3\u30af', tabPlay: '\u518d\u751f', tabKaraoke: '\u30ab\u30e9\u30aa\u30b1', tabLook: '\u8868\u793a', tabShorts: 'Shorts', tabSystem: '\u30b7\u30b9\u30c6\u30e0',
            activeFeatures: '\u6a5f\u80fd\u6709\u52b9',
            adBlock: '\u5e83\u544a\u30d6\u30ed\u30c3\u30af', adBlockSub: '\u52d5\u753b\u5e83\u544a\u3092\u30b9\u30ad\u30c3\u30d7',
            sponsor: '\u30b9\u30dd\u30f3\u30b5\u30fc\u30b9\u30ad\u30c3\u30d7', categories: 'SponsorBlock\u30ab\u30c6\u30b4\u30ea',
            hideShop: '\u30b7\u30e7\u30c3\u30d4\u30f3\u30b0\u975e\u8868\u793a', hideWatermark: '\u900f\u304b\u3057\u975e\u8868\u793a', hideSuper: 'Super Thanks/Gift\u975e\u8868\u793a',
            audioOnly: '\u97f3\u58f0\u306e\u307f\uff08\u9ed2\u753b\u9762\uff09', miniProg: '\u30df\u30cb\u9032\u884c\u30d0\u30fc', cleanWatch: '\u30b7\u30cd\u30de\u30e2\u30fc\u30c9',
            menuAccent: '\u30a2\u30af\u30bb\u30f3\u30c8\u30ab\u30e9\u30fc', menuTextSize: '\u30e1\u30cb\u30e5\u30fc\u6587\u5b57\u30b5\u30a4\u30ba', menuBg: '\u30e1\u30cb\u30e5\u30fc\u900f\u904e\u5ea6',
            menuTextSm: '\u5c0f', menuTextMd: '\u4e2d', menuTextLg: '\u5927',
            accentRed: '\u8d64', accentWhite: '\u767d', accentBlue: '\u9752', accentGreen: '\u7dd1', accentAmber: '\u7425\u73c0',
            plainLrcSpeed: '\u6b4c\u8a5e\u30b9\u30af\u30ed\u30fc\u30eb\u901f\u5ea6', spdSlow: '\u9045\u3044', spdNormal: '\u6a19\u6e96', spdFast: '\u901f\u3044',
            perfMode: '\u30d1\u30d5\u30a9\u30fc\u30de\u30f3\u30b9', perfEco: '\u7701\u96fb\u529b', perfFast: '\u9ad8\u901f',
            clock: '\u30c7\u30b8\u30bf\u30eb\u6642\u8a08', dim: '\u753b\u9762\u6e1b\u5149', language: '\u8a00\u8a9e', reset: '\u30ea\u30bb\u30c3\u30c8', close: '\u9589\u3058\u308b',
            hint: '\u77e2\u5370: \u9078\u629e  \u2022  OK: \u958b\u304f/\u5909\u66f4  \u2022  \u623b\u308b: \u623b\u308b',
            back: '\u623b\u308b', off: 'OFF'
        },
        ar: {
            title: '\u0625\u0639\u062f\u0627\u062f\u0627\u062a YouTube Mod', titleMod: 'MOD', activeFeatures: '\u0645\u064a\u0632\u0629 \u0645\u0641\u0639\u0644\u0629',
            tabBlock: '\u0627\u0644\u062d\u0638\u0631', tabPlay: '\u0627\u0644\u062a\u0634\u063a\u064a\u0644', tabKaraoke: '\u0643\u0627\u0631\u064a\u0648\u0643\u064a', tabLook: '\u0627\u0644\u0645\u0638\u0647\u0631', tabShorts: 'Shorts', tabSystem: '\u0627\u0644\u0646\u0638\u0627\u0645',
            adBlock: '\u062d\u0638\u0631 \u0627\u0644\u0625\u0639\u0644\u0627\u0646\u0627\u062a', adBlockSub: '\u062a\u062e\u0637\u064a \u0625\u0639\u0644\u0627\u0646\u0627\u062a \u0627\u0644\u0641\u064a\u062f\u064a\u0648',
            sponsor: '\u062a\u062e\u0637\u064a \u0627\u0644\u0631\u0639\u0627\u0629', categories: '\u0641\u0626\u0627\u062a SponsorBlock',
            hideShop: '\u0625\u062e\u0641\u0627\u0621 \u0627\u0644\u062a\u0633\u0648\u0642', hideWatermark: '\u0625\u062e\u0641\u0627\u0621 \u0627\u0644\u0639\u0644\u0627\u0645\u0629 \u0627\u0644\u0645\u0627\u0626\u064a\u0629', hideSuper: '\u0625\u062e\u0641\u0627\u0621 Super Thanks/Gift',
            subtitles: '\u0627\u0644\u062a\u0631\u062c\u0645\u0629', subsUnavailable: '\u0644\u0627 \u062a\u0648\u062c\u062f \u062a\u0631\u062c\u0645\u0629 \u0644\u0647\u0630\u0627 \u0627\u0644\u0641\u064a\u062f\u064a\u0648',
            audioOnly: '\u0635\u0648\u062a \u0641\u0642\u0637 (\u0634\u0627\u0634\u0629 \u0633\u0648\u062f\u0627\u0621)', miniProg: '\u0634\u0631\u064a\u0637 \u0627\u0644\u062a\u0642\u062f\u0645 \u0627\u0644\u0645\u0635\u063a\u0631', cleanWatch: '\u0648\u0636\u0639 \u0627\u0644\u0633\u064a\u0646\u0645\u0627',
            menuAccent: '\u0644\u0648\u0646 \u0627\u0644\u0642\u0627\u0626\u0645\u0629', menuTextSize: '\u062d\u062c\u0645 \u062e\u0637 \u0627\u0644\u0642\u0627\u0626\u0645\u0629', menuBg: '\u0634\u0641\u0627\u0641\u064a\u0629 \u0627\u0644\u0642\u0627\u0626\u0645\u0629',
            menuTextSm: '\u0635\u063a\u064a\u0631', menuTextMd: '\u0645\u062a\u0648\u0633\u0637', menuTextLg: '\u0643\u0628\u064a\u0631',
            accentRed: '\u0623\u062d\u0645\u0631', accentWhite: '\u0623\u0628\u064a\u0636', accentBlue: '\u0623\u0632\u0631\u0642', accentGreen: '\u0623\u062e\u0636\u0631', accentAmber: '\u0643\u0647\u0631\u0645\u0627\u0646\u064a',
            plainLrcSpeed: '\u0633\u0631\u0639\u0629 \u062a\u0645\u0631\u064a\u0631 \u0627\u0644\u0643\u0644\u0645\u0627\u062a', spdSlow: '\u0628\u0637\u064a\u0621', spdNormal: '\u0639\u0627\u062f\u064a', spdFast: '\u0633\u0631\u064a\u0639',
            perfMode: '\u0648\u0636\u0639 \u0627\u0644\u0623\u062f\u0627\u0621', perfEco: '\u062a\u0648\u0641\u064a\u0631 \u0627\u0644\u0637\u0627\u0642\u0629', perfFast: '\u0633\u0631\u064a\u0639 \u0627\u0644\u0627\u0633\u062a\u062c\u0627\u0628\u0629',
            clock: '\u0627\u0644\u0633\u0627\u0639\u0629 \u0627\u0644\u0631\u0642\u0645\u064a\u0629', dim: '\u062a\u0639\u062a\u064a\u0645 \u0627\u0644\u0634\u0627\u0634\u0629', language: '\u0627\u0644\u0644\u063a\u0629', reset: '\u0625\u0639\u0627\u062f\u0629 \u0636\u0628\u0637', close: '\u0625\u063a\u0644\u0627\u0642',
            memCleanRunSub: '\u0645\u0633\u062d \u0630\u0627\u0643\u0631\u0629 \u0627\u0644\u0635\u0648\u0631 \u0627\u0644\u0645\u0624\u0642\u062a\u0629', diagLog: '\u0633\u062c\u0644 \u0627\u0644\u062a\u0634\u062e\u064a\u0635', diagLogClear: '\u0645\u0633\u062d \u0633\u062c\u0644 \u0627\u0644\u062a\u0634\u062e\u064a\u0635',
            coffee: '\u0627\u062f\u0639\u0645 \u0627\u0644\u0645\u0634\u0631\u0648\u0639', coffeeSub: '\u0639\u0631\u0636 \u0631\u0645\u0632 QR \u0644\u0644\u062f\u0639\u0645',
            coffeeHint: '\u0627\u0645\u0633\u062d \u0627\u0644\u0631\u0645\u0632 \u0628\u0627\u0644\u0647\u0627\u062a\u0641 \u2022 \u0627\u0636\u063a\u0637 OK / \u0631\u062c\u0648\u0639 \u0644\u0644\u0625\u063a\u0644\u0627\u0642',
            coffeeErr: '\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u0631\u0645\u0632 QR. \u062a\u062d\u0642\u0642 \u0645\u0646 \u0627\u0644\u0627\u062a\u0635\u0627\u0644 \u0628\u0627\u0644\u0625\u0646\u062a\u0631\u0646\u062a.',
            hint: '\u0627\u0644\u0623\u0633\u0647\u0645: \u062a\u0646\u0642\u0644  \u2022  OK: \u0641\u062a\u062d/\u062a\u063a\u064a\u064a\u0631  \u2022  \u0631\u062c\u0648\u0639: \u0627\u0644\u0639\u0648\u062f\u0629',
            back: '\u0631\u062c\u0648\u0639', off: '\u0625\u064a\u0642\u0627\u0641'
        }
    };
    var menuEl = null;
    var menuShellEl = null;
    var menuMainEl = null;
    var menuTabsEl = null;
    var menuListEl = null;
    var menuTrackEl = null;
    var menuBarEl = null;
    var menuThumbEl = null;
    var menuTitleEl = null;
    var menuTitleModEl = null;
    var menuSubEl = null;
    var menuHintEl = null;
    var menuTab = 0;
    var menuIndex = 0;
    var menuScrollY = 0;
    var menuFocus = 'side';
    var menuPage = 'main';
    var menuGuardUntil = 0;
    var menuPosEl = null;
    var menuCrumbEl = null;
    var menuCrumbTxtEl = null;
    var resetConfirmUntil = 0;

    var LANG_LIST = ['id', 'en', 'ms', 'es', 'ja', 'ar'];
    var LANG_LABELS = { id: 'Indonesia', en: 'English', ms: 'Melayu', es: 'Espa\u00f1ol', ja: '\u65e5\u672c\u8a9e', ar: '\u0627\u0644\u0639\u0631\u0628\u064a\u0629' };
    function lang() {
        var v = storageGet(LANG_KEY);
        return (v && STR[v]) ? v : 'id';
    }
    function cycleLang(dir) {
        var cur = lang();
        var idx = LANG_LIST.indexOf(cur);
        if (idx < 0) idx = 0;
        var step = (typeof dir === 'number' && dir < 0) ? -1 : 1;
        idx = (idx + step + LANG_LIST.length) % LANG_LIST.length;
        storageSet(LANG_KEY, LANG_LIST[idx]);
    }
    function t(key) {
        var code = lang();
        var table = STR[code] || STR.id;
        if (table && table[key]) return table[key];
        if (code !== 'id' && STR.en && STR.en[key]) return STR.en[key];
        return (STR.id && STR.id[key]) || key;
    }
    function catLabel(cat) {
        var table = CAT_LABEL[lang()] || CAT_LABEL.id;
        return table[cat] || cat;
    }

    var syncClockFn = null;
    function clockEnabled() {
        return storageGet(CLOCK_KEY) !== '0';
    }
    function setClockEnabled(v) {
        storageSet(CLOCK_KEY, v ? '1' : '0');
        if (syncClockFn) {
            try { syncClockFn(); } catch (_) {}
        }
    }
    function categoryOverrides() {
        var raw = storageGet(CAT_KEY);
        if (!raw) return {};
        try {
            var o = JSON.parse(raw);
            return o && typeof o === 'object' ? o : {};
        } catch (_) {
            return {};
        }
    }
    function setCategoryEnabled(cat, v) {
        var o = categoryOverrides();
        o[cat] = !!v;
        storageSet(CAT_KEY, JSON.stringify(o));
    }
    function reloadSegments() {
        var vid = currentVideoId || videoIdFromHash();
        if (!vid) return;
        delete cache[vid];
        delete requested[vid];
        segments = [];
        resetSkipState();
        if (sbEnabled()) loadSegments(vid);
    }

    function playerEl() {
        return document.getElementById('ytlr-player__player-container-player') ||
            document.querySelector('.html5-video-player');
    }
    function playerCall(name, args) {
        var p = playerEl();
        if (!p || typeof p[name] !== 'function') return undefined;
        try { return p[name].apply(p, args || []); } catch (_) { return undefined; }
    }
    function currentQuality() {
        var q = storageGet(QUALITY_KEY);
        return QUALITIES.indexOf(q) >= 0 ? q : 'auto';
    }
    function qualityLabel(q) {
        if (q === 'auto') return t('auto');
        return q === 'hd1080' ? '1080p' : '720p';
    }
    var lastQualityKey = '';
    var qualityBusyUntil = 0;
    function applyQuality(force) {
        var q = currentQuality();
        var p = playerEl();
        if (!p) return;
        if (q === 'auto') {
            lastQualityKey = '';
            qualityBusyUntil = 0;
            if (force) playerCall('setPlaybackQualityRange', ['default', 'default']);
            return;
        }
        var key = (videoIdFromHash() || '') + ':' + q;
        if (!force && lastQualityKey === key) return;
        var levels = [];
        try { levels = p.getAvailableQualityLevels ? p.getAvailableQualityLevels() : []; } catch (_) {}
        if (levels && levels.length && levels.indexOf(q) < 0) return;
        var cur = '';
        try { cur = p.getPlaybackQuality ? p.getPlaybackQuality() : ''; } catch (_) {}
        if (cur === q) {
            lastQualityKey = key;
            return;
        }
        if (Date.now() < qualityBusyUntil) return;
        playerCall('setPlaybackQualityRange', [q, q]);
        lastQualityKey = key;
        qualityBusyUntil = Date.now() + 8000;
        setTimeout(function () {
            var v = document.querySelector('video');
            if (!v || v.videoWidth === 0) playerCall('playVideo');
        }, 4000);
    }
    function cycleQuality(dir) {
        var idx = QUALITIES.indexOf(currentQuality());
        if (idx < 0) idx = 0;
        var step = dir < 0 ? -1 : 1;
        storageSet(QUALITY_KEY, QUALITIES[(idx + step + QUALITIES.length) % QUALITIES.length]);
        applyQuality(true);
    }
    function pickBestCaptionTrack(list) {
        if (!list || !list.length) return null;
        var want = lang();
        var i;
        for (i = 0; i < list.length; i++) {
            var lc = String((list[i] && list[i].languageCode) || '').toLowerCase();
            if (lc && (lc === want || lc.indexOf(want + '-') === 0)) return list[i];
        }
        for (i = 0; i < list.length; i++) {
            var en = String((list[i] && list[i].languageCode) || '').toLowerCase();
            if (en && (en === 'en' || en.indexOf('en-') === 0)) return list[i];
        }
        return list[0];
    }
    function subtitlesOn() {
        var p = playerEl();
        if (!p) return false;
        try {
            if (typeof p.isSubtitlesOn === 'function' && p.isSubtitlesOn()) return true;
        } catch (_) {}
        try {
            if (typeof p.getOption === 'function') {
                var tr = p.getOption('captions', 'track');
                if (tr && typeof tr === 'object' && tr.languageCode) return true;
            }
        } catch (_) {}
        return false;
    }
    var subTimer = null;
    function refreshMenuAfterSub() {
        if (menuOpen()) renderMenu();
    }
    function toggleSubtitles() {
        if (subTimer) {
            clearInterval(subTimer);
            subTimer = null;
        }
        if (subtitlesOn()) {
            playerCall('setOption', ['captions', 'track', {}]);
            if (subtitlesOn()) playerCall('toggleSubtitles');
            if (subtitlesOn()) playerCall('toggleSubtitlesOn');
            refreshMenuAfterSub();
            setTimeout(refreshMenuAfterSub, 250);
            return;
        }
        playerCall('loadModule', ['captions']);
        playerCall('createSubtitlesModuleIfNeeded');
        var tries = 0;
        var checkAndEnable = function () {
            var p = playerEl();
            var list = [];
            try { list = p && p.getOption ? p.getOption('captions', 'tracklist') : []; } catch (_) {}
            if (subtitlesOn()) {
                if (subTimer) { clearInterval(subTimer); subTimer = null; }
                refreshMenuAfterSub();
                return true;
            }
            if (list && list.length > 0) {
                if (subTimer) { clearInterval(subTimer); subTimer = null; }
                var pick = pickBestCaptionTrack(list);
                if (pick) {
                    playerCall('setOption', ['captions', 'track', pick]);
                    playerCall('setOption', ['captions', 'reload', true]);
                }
                setTimeout(function () {
                    if (!subtitlesOn()) {
                        if (p && typeof p.toggleSubtitles === 'function') {
                            playerCall('toggleSubtitles');
                        } else {
                            playerCall('toggleSubtitlesOn');
                        }
                    }
                    refreshMenuAfterSub();
                }, 250);
                return true;
            }
            tries++;
            if (tries >= 8) {
                if (subTimer) { clearInterval(subTimer); subTimer = null; }
                if (p && typeof p.toggleSubtitles === 'function') {
                    playerCall('toggleSubtitles');
                } else {
                    playerCall('toggleSubtitlesOn');
                }
                setTimeout(function () {
                    if (!subtitlesOn()) {
                        toast(t('subsUnavailable'));
                    }
                    refreshMenuAfterSub();
                }, 300);
                return true;
            }
            return false;
        };
        if (!checkAndEnable()) {
            subTimer = setInterval(checkAndEnable, 400);
        }
    }
    function autonavEnabled() {
        return storageGet(AUTONAV_KEY) !== '0';
    }
    function applyAutonav() {
        if (storageGet(AUTONAV_KEY) === null) return;
        playerCall('setAutonavState', [autonavEnabled() ? 1 : 2]);
    }
    function cycleAutonav() {
        storageSet(AUTONAV_KEY, autonavEnabled() ? '0' : '1');
        applyAutonav();
    }
    __ytmodEvery('quality', function () { applyQuality(false); }, 3000);
    __ytmodEvery('autonav', applyAutonav, 5000);

    function currentSpeed() {
        var v = parseFloat(storageGet(SPEED_KEY));
        return isFinite(v) && v > 0 ? v : 1;
    }
    function applySpeed() {
        var v = document.querySelector('video');
        if (!v) return;
        var s = currentSpeed();
        if (Math.abs(v.playbackRate - s) > 0.001) {
            try { v.playbackRate = s; } catch (_) {}
        }
    }
    function cycleSpeed(dir) {
        var idx = SPEEDS.indexOf(currentSpeed());
        if (idx < 0) idx = 1;
        var step = dir < 0 ? -1 : 1;
        storageSet(SPEED_KEY, String(SPEEDS[(idx + step + SPEEDS.length) % SPEEDS.length]));
        applySpeed();
    }

    function sleepMinutes() {
        var v = parseInt(storageGet(SLEEP_MIN_KEY), 10);
        return isFinite(v) && v > 0 ? v : 0;
    }
    function sleepUntil() {
        var v = parseInt(storageGet(SLEEP_UNTIL_KEY), 10);
        return isFinite(v) && v > Date.now() ? v : 0;
    }
    function sleepLabel() {
        var until = sleepUntil();
        if (!until) return t('off');
        return Math.max(1, Math.ceil((until - Date.now()) / 60000)) + ' ' + t('minutes');
    }
    function cycleSleep(dir) {
        var idx = SLEEP_OPTIONS.indexOf(sleepMinutes());
        if (idx < 0) idx = 0;
        var step = dir < 0 ? -1 : 1;
        var next = SLEEP_OPTIONS[(idx + step + SLEEP_OPTIONS.length) % SLEEP_OPTIONS.length];
        storageSet(SLEEP_MIN_KEY, String(next));
        storageSet(SLEEP_UNTIL_KEY, next > 0 ? String(Date.now() + next * 60000) : '');
    }
    function sleepTick() {
        var until = parseInt(storageGet(SLEEP_UNTIL_KEY), 10);
        if (!until || !isFinite(until) || Date.now() < until) return;
        storageSet(SLEEP_UNTIL_KEY, '');
        storageSet(SLEEP_MIN_KEY, '0');
        var v = document.querySelector('video');
        if (v && !v.paused) {
            try { v.pause(); } catch (_) {}
        }
        toast(t('sleepDone'));
        if (menuOpen()) renderMenu();
    }

    function resetSettings() {
        var keys = [];
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (k && k.indexOf('ytmod_') === 0) keys.push(k);
            }
            for (var j = 0; j < keys.length; j++) localStorage.removeItem(keys[j]);
        } catch (_) {}
        segments = [];
        requested = {};
        cache = {};
        cacheOrder = [];
        resetKaraokeState(true);
        removeKaraoke();
        stopMic();
        applyDim();
        renderAudioOnly();
        miniProgTick();
        window.__ytmodPerfEco = true;
        applyVisualMods();
        if (subTimer) {
            clearInterval(subTimer);
            subTimer = null;
        }
        lastQualityKey = '';
        qualityBusyUntil = 0;
        resetSkipState();
        applySpeed();
        if (videoSource) applyVocal();
        var vid = videoIdFromHash();
        if (vid) loadSegments(vid);
        closeMenu();
        toast(t('resetDone'));
    }

    __ytmodEvery('speed', applySpeed, 1000);
    __ytmodEvery('sleep', sleepTick, 1000);

    /* ---------- v2.5.1 mod helpers ---------- */

    var APP_VERSION = '2.5.1';
    var AUDIO_ONLY_KEY = 'ytmod_audio_only';
    var MINI_PROG_KEY = 'ytmod_mini_progress';
    var CLEAN_WATCH_KEY = 'ytmod_clean_watch';
    var ACCENT_KEY = 'ytmod_menu_accent';
    var ACCENT_MODES = ['red', 'white', 'blue', 'green', 'amber'];
    var ACCENT_HEX = { red: '#ff2e2e', white: '#f4f4f6', blue: '#3b82f6', green: '#10b981', amber: '#f59e0b' };
    var PLAIN_LRC_SPD_KEY = 'ytmod_plain_lrc_speed';
    var PLAIN_LRC_SPDS = ['slow', 'normal', 'fast'];
    var HIDE_WM_KEY = 'ytmod_hide_watermark';
    var HIDE_SUPER_KEY = 'ytmod_hide_super';
    var PERF_KEY = 'ytmod_perf_mode';
    var AUDIO_ONLY_ID = 'ytmod-audio-only';
    try { localStorage.removeItem(AUDIO_ONLY_KEY); } catch (_) {}
    var MINI_PROG_ID = 'ytmod-mini-prog';
    var SB_CAT_COLORS = {
        sponsor: '#00d400', selfpromo: '#ffff00', interaction: '#cc00ff',
        intro: '#00ffff', outro: '#3b82f6', preview: '#008fd6',
        music_offtopic: '#ff9900', filler: '#7300ff'
    };
    var MENU_BG_KEY = 'ytmod_menu_bg';
    var FADE_KEY = 'ytmod_fade_fx';
    var HIDE_SHOP_KEY = 'ytmod_hide_shop';
    var MEM_CLEAN_KEY = 'ytmod_mem_clean';
    var MENU_BG_MODES = ['glass', 'solid', 'opaque'];
    var MENU_TEXT_KEY = 'ytmod_menu_text_size';
    var MENU_TEXT_SIZES = ['sm', 'md', 'lg'];
    var V248_STYLE_ID = 'ytmod-v248-style';
    var menuCloseTimer = null;

    function menuBgMode() {
        var v = storageGet(MENU_BG_KEY);
        return (v === 'glass' || v === 'opaque') ? v : 'solid';
    }
    function menuBgLabel() {
        var m = menuBgMode();
        if (m === 'solid') return t('menuBgSolid');
        if (m === 'opaque') return t('menuBgOpaque');
        return t('menuBgGlass');
    }
    function cycleMenuBg(dir) {
        var cur = menuBgMode();
        var idx = MENU_BG_MODES.indexOf(cur);
        if (idx < 0) idx = 0;
        var step = (typeof dir === 'number' && dir < 0) ? -1 : 1;
        idx = (idx + step + MENU_BG_MODES.length) % MENU_BG_MODES.length;
        storageSet(MENU_BG_KEY, MENU_BG_MODES[idx]);
        applyVisualMods();
    }
    function menuTextSize() {
        var v = storageGet(MENU_TEXT_KEY);
        return (v === 'sm' || v === 'lg') ? v : 'md';
    }
    function menuTextSizeLabel() {
        var s = menuTextSize();
        if (s === 'sm') return t('menuTextSm');
        if (s === 'lg') return t('menuTextLg');
        return t('menuTextMd');
    }
    function cycleMenuTextSize(dir) {
        var cur = menuTextSize();
        var idx = MENU_TEXT_SIZES.indexOf(cur);
        if (idx < 0) idx = 1;
        var step = (typeof dir === 'number' && dir < 0) ? -1 : 1;
        idx = (idx + step + MENU_TEXT_SIZES.length) % MENU_TEXT_SIZES.length;
        storageSet(MENU_TEXT_KEY, MENU_TEXT_SIZES[idx]);
        applyVisualMods();
        if (menuOpen()) scrollSelectedCard();
    }
    function fadeFxEnabled() { return storageGet(FADE_KEY) !== '0'; }
    function setFadeFxEnabled(v) { storageSet(FADE_KEY, v ? '1' : '0'); applyVisualMods(); }
    function hideShopEnabled() { return storageGet(HIDE_SHOP_KEY) !== '0'; }
    function setHideShopEnabled(v) { storageSet(HIDE_SHOP_KEY, v ? '1' : '0'); applyVisualMods(); }
    function memCleanEnabled() { return storageGet(MEM_CLEAN_KEY) !== '0'; }
    function setMemCleanEnabled(v) { storageSet(MEM_CLEAN_KEY, v ? '1' : '0'); }

    function audioOnlyEnabled() { return storageGet(AUDIO_ONLY_KEY) === '1'; }
    function setAudioOnlyEnabled(v) {
        storageSet(AUDIO_ONLY_KEY, v ? '1' : '0');
        renderAudioOnly();
    }
    function renderAudioOnly() {
        var el = document.getElementById(AUDIO_ONLY_ID);
        if (!audioOnlyEnabled()) {
            if (el && el.parentNode) el.parentNode.removeChild(el);
            return;
        }
        if (!el) {
            el = document.createElement('div');
            el.id = AUDIO_ONLY_ID;
            el.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483550;background:#000;display:flex;align-items:flex-end;justify-content:center;padding:28px;cursor:pointer;';
            var tip = document.createElement('div');
            tip.id = AUDIO_ONLY_ID + '-tip';
            tip.style.cssText = 'font-family:SamsungOne,Roboto,Arial,sans-serif;font-size:14px;color:rgba(255,255,255,.32);letter-spacing:0.2px;';
            el.appendChild(tip);
            el.addEventListener('click', function () { setAudioOnlyEnabled(false); });
            (document.body || document.documentElement).appendChild(el);
        }
        var tipEl = document.getElementById(AUDIO_ONLY_ID + '-tip');
        if (tipEl) tipEl.textContent = t('audioOnlyHint');
    }

    function miniProgEnabled() { return storageGet(MINI_PROG_KEY) === '1'; }
    function setMiniProgEnabled(v) {
        storageSet(MINI_PROG_KEY, v ? '1' : '0');
        miniProgTick();
    }
    function miniProgTick() {
        var bar = document.getElementById(MINI_PROG_ID);
        if (!miniProgEnabled()) {
            if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
            return;
        }
        var v = document.querySelector('video');
        if (!v || !isFinite(v.duration) || v.duration <= 0 || !isFinite(v.currentTime)) {
            if (bar) bar.style.display = 'none';
            return;
        }
        if (!bar) {
            bar = document.createElement('div');
            bar.id = MINI_PROG_ID;
            bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:2px;z-index:2147483510;background:rgba(255,255,255,.16);pointer-events:none;';
            var fill = document.createElement('div');
            fill.id = MINI_PROG_ID + '-fill';
            fill.style.cssText = 'position:absolute;left:0;top:0;bottom:0;width:0%;';
            var segs = document.createElement('div');
            segs.id = MINI_PROG_ID + '-segs';
            segs.style.cssText = 'position:absolute;left:0;right:0;top:0;bottom:0;pointer-events:none;';
            bar.appendChild(fill);
            bar.appendChild(segs);
            (document.body || document.documentElement).appendChild(bar);
        }
        bar.style.display = 'block';
        var pct = Math.max(0, Math.min(100, (v.currentTime / v.duration) * 100));
        var fillEl = document.getElementById(MINI_PROG_ID + '-fill');
        if (fillEl) {
            fillEl.style.width = pct.toFixed(2) + '%';
            fillEl.style.background = ACCENT_HEX[menuAccent()] || '#ff2e2e';
        }
        var segsEl = document.getElementById(MINI_PROG_ID + '-segs');
        if (segsEl) {
            var sig = currentVideoId + ':' + segments.length + ':' + Math.round(v.duration);
            if (segsEl.getAttribute('data-sig') !== sig) {
                segsEl.setAttribute('data-sig', sig);
                segsEl.textContent = '';
                for (var i = 0; i < segments.length; i++) {
                    var s = segments[i];
                    var sL = Math.max(0, Math.min(100, (s.start / v.duration) * 100));
                    var sW = Math.max(0.4, Math.min(100 - sL, ((s.end - s.start) / v.duration) * 100));
                    var mk = document.createElement('div');
                    mk.style.cssText = 'position:absolute;top:0;bottom:0;left:' + sL.toFixed(2) + '%;width:' + sW.toFixed(2) + '%;background:' + (SB_CAT_COLORS[s.category] || '#ffaa00') + ';opacity:.85;';
                    segsEl.appendChild(mk);
                }
            }
        }
    }
    __ytmodEvery('miniProg', miniProgTick, 500);

    function cleanWatchEnabled() { return storageGet(CLEAN_WATCH_KEY) === '1'; }
    function setCleanWatchEnabled(v) { storageSet(CLEAN_WATCH_KEY, v ? '1' : '0'); applyVisualMods(); }

    function menuAccent() {
        var v = storageGet(ACCENT_KEY);
        return ACCENT_HEX[v] ? v : 'red';
    }
    function menuAccentLabel() {
        var a = menuAccent();
        if (a === 'white') return t('accentWhite');
        if (a === 'blue') return t('accentBlue');
        if (a === 'green') return t('accentGreen');
        if (a === 'amber') return t('accentAmber');
        return t('accentRed');
    }
    function cycleMenuAccent(dir) {
        var idx = ACCENT_MODES.indexOf(menuAccent());
        if (idx < 0) idx = 0;
        var step = (typeof dir === 'number' && dir < 0) ? -1 : 1;
        idx = (idx + step + ACCENT_MODES.length) % ACCENT_MODES.length;
        storageSet(ACCENT_KEY, ACCENT_MODES[idx]);
        applyVisualMods();
        miniProgTick();
    }

    function plainLrcSpeed() {
        var v = storageGet(PLAIN_LRC_SPD_KEY);
        return (v === 'slow' || v === 'fast') ? v : 'normal';
    }
    function plainLrcSpeedMult() {
        var s = plainLrcSpeed();
        if (s === 'slow') return 0.75;
        if (s === 'fast') return 1.35;
        return 1.0;
    }
    function plainLrcSpeedLabel() {
        var s = plainLrcSpeed();
        if (s === 'slow') return t('spdSlow');
        if (s === 'fast') return t('spdFast');
        return t('spdNormal');
    }
    function cyclePlainLrcSpeed(dir) {
        var idx = PLAIN_LRC_SPDS.indexOf(plainLrcSpeed());
        if (idx < 0) idx = 1;
        var step = (typeof dir === 'number' && dir < 0) ? -1 : 1;
        idx = (idx + step + PLAIN_LRC_SPDS.length) % PLAIN_LRC_SPDS.length;
        storageSet(PLAIN_LRC_SPD_KEY, PLAIN_LRC_SPDS[idx]);
    }

    function hideWatermarkEnabled() { return storageGet(HIDE_WM_KEY) === '1'; }
    function setHideWatermarkEnabled(v) { storageSet(HIDE_WM_KEY, v ? '1' : '0'); applyVisualMods(); }

    function hideSuperEnabled() { return storageGet(HIDE_SUPER_KEY) !== '0'; }
    function setHideSuperEnabled(v) { storageSet(HIDE_SUPER_KEY, v ? '1' : '0'); applyVisualMods(); }

    function perfMode() { return storageGet(PERF_KEY) === 'fast' ? 'fast' : 'eco'; }
    function perfModeLabel() { return perfMode() === 'fast' ? t('perfFast') : t('perfEco'); }
    function cyclePerfMode() {
        var next = perfMode() === 'fast' ? 'eco' : 'fast';
        storageSet(PERF_KEY, next);
        window.__ytmodPerfEco = (next !== 'fast');
    }

    function applyVisualMods() {
        try {
            var st = document.getElementById(V248_STYLE_ID);
            if (!st) {
                st = document.createElement('style');
                st.id = V248_STYLE_ID;
                (document.head || document.documentElement).appendChild(st);
            }
            var m = menuBgMode();
            var css = '';
            if (m === 'glass') {
                css += '#' + MENU_ID + ' .m-shell{background:rgba(18,22,32,0.62)!important;border:1px solid rgba(255,255,255,0.16)!important;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);}';
            } else if (m === 'solid') {
                css += '#' + MENU_ID + ' .m-shell{background:rgba(18,22,32,0.78)!important;border:1px solid rgba(255,255,255,0.14)!important;-webkit-backdrop-filter:none;backdrop-filter:none;}';
            } else {
                css += '#' + MENU_ID + ' .m-shell{background:rgba(16,20,28,0.90)!important;border:1px solid rgba(255,255,255,0.14)!important;-webkit-backdrop-filter:none;backdrop-filter:none;}';
            }
            if (fadeFxEnabled()) {
                css += '#' + MENU_ID + '{opacity:0;-webkit-transition:opacity 0.22s ease;transition:opacity 0.22s ease;}';
                css += '#' + MENU_ID + '.ytmod-open{opacity:1;}';
                css += '#' + MENU_ID + ' .m-shell{-webkit-transition:-webkit-transform 0.24s cubic-bezier(.16,1,.3,1),opacity 0.22s ease;transition:transform 0.24s cubic-bezier(.16,1,.3,1),opacity 0.22s ease;-webkit-transform:translateX(22px);transform:translateX(22px);opacity:0;}';
                css += '#' + MENU_ID + '.ytmod-open .m-shell{-webkit-transform:translateX(0);transform:translateX(0);opacity:1;}';
            } else {
                css += '#' + MENU_ID + '{opacity:1!important;-webkit-transition:none!important;transition:none!important;}';
                css += '#' + MENU_ID + ' .m-shell{-webkit-transform:none!important;transform:none!important;opacity:1!important;-webkit-transition:none!important;transition:none!important;}';
            }
            var ts = menuTextSize();
            if (ts === 'sm') {
                css += '#' + MENU_ID + ' .m-shell{width:31%;max-width:400px;}';
                css += '#' + MENU_ID + ' .m-brand-yt,#' + MENU_ID + ' .m-brand-mod{font-size:19px;}';
                css += '#' + MENU_ID + ' .m-ver-pill,#' + MENU_ID + ' .m-sub{font-size:11px;}';
                css += '#' + MENU_ID + ' .mtab{font-size:10px;padding:5px 2px;}';
                css += '#' + MENU_ID + ' .mtab-ico{font-size:15px;}';
                css += '#' + MENU_ID + ' .mtitle{font-size:14.5px;}';
                css += '#' + MENU_ID + ' .msub{font-size:11.5px;}';
                css += '#' + MENU_ID + ' .mval,#' + MENU_ID + ' .mval-pill{font-size:12px;}';
                css += '#' + MENU_ID + ' .m-hint{font-size:10px;}';
            } else if (ts === 'lg') {
                css += '#' + MENU_ID + ' .m-shell{width:37%;max-width:486px;}';
                css += '#' + MENU_ID + ' .m-brand-yt,#' + MENU_ID + ' .m-brand-mod{font-size:23px;}';
                css += '#' + MENU_ID + ' .m-ver-pill,#' + MENU_ID + ' .m-sub{font-size:13px;}';
                css += '#' + MENU_ID + ' .mtab{font-size:12px;padding:7px 2px;}';
                css += '#' + MENU_ID + ' .mtab-ico{font-size:19px;}';
                css += '#' + MENU_ID + ' .mtitle{font-size:18px;}';
                css += '#' + MENU_ID + ' .msub{font-size:13.5px;}';
                css += '#' + MENU_ID + ' .mval,#' + MENU_ID + ' .mval-pill{font-size:14.5px;}';
                css += '#' + MENU_ID + ' .m-hint{font-size:12px;}';
            }
            if (hideShopEnabled()) {
                css += 'ytlr-shopping-overlay-renderer,ytlr-product-card-renderer,ytlr-merch-shelf-renderer,ytlr-featured-product-banner-renderer,ytlr-paid-content-overlay-renderer,[data-type="shopping"],[data-testid*="shopping"]{display:none!important;}';
            }
            var acc = ACCENT_HEX[menuAccent()] || '#ff2e2e';
            var knobClr = (acc === '#f4f4f6') ? '#111214' : '#ffffff';
            css += '#' + MENU_ID + ' .m-brand-dot{background:' + acc + '!important;}';
            css += '#' + MENU_ID + ' .m-crumb-arr{color:' + acc + '!important;}';
            css += '#' + MENU_ID + ' .mcard.sel{box-shadow:inset 3px 0 0 ' + acc + '!important;}';
            css += '#' + MENU_ID + ' .m-shell[dir="rtl"] .mcard.sel{box-shadow:inset -3px 0 0 ' + acc + '!important;}';
            css += '#' + MENU_ID + ' .mtab.sel{color:' + acc + '!important;}';
            css += '#' + MENU_ID + ' .msw.on{background:' + acc + '!important;}';
            css += '#' + MENU_ID + ' .msw.on .mknob{background:' + knobClr + '!important;}';
            if (cleanWatchEnabled()) {
                css += 'ytlr-watch-metadata,ytlr-video-metadata-line,ytlr-info-cards-renderer,ytlr-endscreen-renderer,ytlr-live-chat-renderer,ytlr-chat-panel-renderer,.ytp-ce-element,.ytp-cards-button,.iv-card{display:none!important;}';
            }
            if (hideWatermarkEnabled()) {
                css += 'ytlr-branding-watermark-renderer,.branding-img,.ytp-watermark,.iv-branding{display:none!important;}';
            }
            if (hideSuperEnabled()) {
                css += 'ytlr-live-chat-renderer ytlr-paid-message-renderer,ytlr-button-renderer[data-action-type*="THANKS"],[aria-label*="Super Thanks"],[aria-label*="Super Chat"],[aria-label*="Gift"],ytlr-super-chat-ticker-renderer{display:none!important;}';
            }
            st.textContent = css;
        } catch (_) {}
    }

    function compareVersions(a, b) {
        var pa = String(a || '').replace(/^v/i, '').split('.');
        var pb = String(b || '').replace(/^v/i, '').split('.');
        var len = Math.max(pa.length, pb.length);
        for (var i = 0; i < len; i++) {
            var na = parseInt(pa[i] || '0', 10) || 0;
            var nb = parseInt(pb[i] || '0', 10) || 0;
            if (na > nb) return 1;
            if (na < nb) return -1;
        }
        return 0;
    }

    function checkForUpdates() {
        toast(t('updateChecking'));
        try {
            var xhr = new XMLHttpRequest();
            xhr.open('GET', 'https://api.github.com/repos/arifstia/youtube-mod-rust/releases/latest', true);
            xhr.timeout = 10000;
            xhr.onreadystatechange = function () {
                if (xhr.readyState !== 4) return;
                if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText) {
                    try {
                        var data = JSON.parse(xhr.responseText);
                        var tag = (data && data.tag_name) ? String(data.tag_name).replace(/^v/i, '') : '';
                        if (!tag) { toast(t('updateFail')); return; }
                        if (compareVersions(tag, APP_VERSION) > 0) {
                            toast(t('updateAvail').replace('{ver}', tag).replace('{cur}', APP_VERSION));
                        } else {
                            toast(t('updateLatest').replace('{cur}', APP_VERSION));
                        }
                    } catch (_) {
                        toast(t('updateFail'));
                    }
                } else {
                    toast(t('updateFail'));
                }
            };
            xhr.onerror = function () { toast(t('updateFail')); };
            xhr.ontimeout = function () { toast(t('updateFail')); };
            xhr.send();
        } catch (_) {
            toast(t('updateFail'));
        }
    }

    function runMemoryClean(manual) {
        if (!manual && !memCleanEnabled()) return;
        try {
            var hidden = document.querySelectorAll('ytlr-ad-slot-renderer, ytlr-ad-renderer, ytlr-in-feed-ad-layout-renderer, ytlr-promoted-sparkles-web-renderer');
            for (var i = 0; i < hidden.length; i++) {
                var el = hidden[i];
                if (el && el.style && el.style.display === 'none' && el.parentNode) {
                    el.parentNode.removeChild(el);
                }
            }
            if (cache && typeof cache === 'object') {
                var ck = Object.keys(cache);
                if (ck.length > 60) {
                    for (var c = 0; c < ck.length - 30; c++) delete cache[ck[c]];
                }
            }
            if (requested && typeof requested === 'object') {
                var rk = Object.keys(requested);
                if (rk.length > 80) {
                    for (var r = 0; r < rk.length - 40; r++) delete requested[rk[r]];
                }
            }
            if (manual) toast(t('memCleanedToast'));
        } catch (_) {}
    }
    __ytmodEvery('memClean', function () { runMemoryClean(false); }, 60000);
    setTimeout(applyVisualMods, 150);

    /* ---------- menu data ---------- */

    function menuTabs() {
        return [
            { id: 'block', icon: '\ud83d\udee1', label: t('tabBlock') },
            { id: 'play', icon: '\u25b6', label: t('tabPlay') },
            { id: 'karaoke', icon: '\ud83c\udfa4', label: t('tabKaraoke') },
            { id: 'look', icon: '\ud83c\udfa8', label: t('tabLook') },
            { id: 'shorts', icon: '\u26a1', label: t('tabShorts') },
            { id: 'system', icon: '\u2699', label: t('tabSystem') }
        ];
    }
    function activeCount() {
        var n = 0;
        if (adBlockEnabled()) n++;
        if (sbEnabled()) n++;
        if (karaokeEnabled()) n++;
        if (micEnabled()) n++;
        if (micEchoEnabled()) n++;
        if (vocalEnabled()) n++;
        if (clockEnabled()) n++;
        if (dimLevel() > 0) n++;
        if (autonavEnabled()) n++;
        if (shortsEnabled()) n++;
        if (hideShopEnabled()) n++;
        if (memCleanEnabled()) n++;
        if (hideWatermarkEnabled()) n++;
        if (hideSuperEnabled()) n++;
        if (audioOnlyEnabled()) n++;
        if (miniProgEnabled()) n++;
        if (cleanWatchEnabled()) n++;
        return n;
    }
    function tabRows(id) {
        var rows = [];
        if (id === 'block') {
            rows.push({ label: t('adBlock'), sub: t('adBlockSub'), on: adBlockEnabled(), kind: 'toggle', change: function () { setAdBlockEnabled(!adBlockEnabled()); } });
            rows.push({ label: t('sponsor'), sub: t('sbSub') + ' \u00b7 ' + segments.length + ' ' + t('segments'), on: sbEnabled(), kind: 'toggle', change: function () { setSbEnabled(!sbEnabled()); refreshSb(); } });
            rows.push({ label: t('categories'), sub: wantedCategories().length + '/' + CATS.length + ' ' + t('catSub'), value: '\u25b8', kind: 'submenu', change: function () { menuPage = 'categories'; menuIndex = 0; menuScrollY = 0; renderMenu(); } });
            rows.push({ label: t('hideShop'), sub: t('hideShopSub'), on: hideShopEnabled(), kind: 'toggle', change: function () { setHideShopEnabled(!hideShopEnabled()); } });
            rows.push({ label: t('hideWatermark'), sub: t('hideWatermarkSub'), on: hideWatermarkEnabled(), kind: 'toggle', change: function () { setHideWatermarkEnabled(!hideWatermarkEnabled()); } });
            rows.push({ label: t('hideSuper'), sub: t('hideSuperSub'), on: hideSuperEnabled(), kind: 'toggle', change: function () { setHideSuperEnabled(!hideSuperEnabled()); } });
        } else if (id === 'play') {
            rows.push({ label: t('quality'), sub: t('qualitySub'), value: qualityLabel(currentQuality()), kind: 'value', change: cycleQuality });
            rows.push({ label: t('subtitles'), sub: t('subsSub'), on: subtitlesOn(), kind: 'toggle', change: function () { toggleSubtitles(); } });
            rows.push({ label: t('autoplay'), sub: t('autoplaySub'), on: autonavEnabled(), kind: 'toggle', change: cycleAutonav });
            rows.push({ label: t('speed'), sub: t('speedSub'), value: currentSpeed() + '\u00d7', kind: 'value', change: cycleSpeed });
            rows.push({ label: t('sleep'), sub: t('sleepSub'), value: sleepLabel(), kind: 'value', change: cycleSleep });
            rows.push({ label: t('audioOnly'), sub: t('audioOnlySub'), on: audioOnlyEnabled(), kind: 'toggle', change: function () { setAudioOnlyEnabled(!audioOnlyEnabled()); } });
        } else if (id === 'karaoke') {
            rows.push({ label: t('karaoke'), sub: t('karaokeSub'), on: karaokeEnabled(), kind: 'toggle', change: function () { setKaraoke(!karaokeEnabled()); } });
            rows.push({ label: t('lrcRetry'), sub: t('lrcRetrySub'), value: '1', kind: 'action', change: function () { retryKaraoke(); closeMenu(); toast(t('toastLrcReload')); } });
            rows.push({ label: t('sync'), sub: t('syncSub'), value: offsetLabel(), kind: 'value', change: function (dir) { adjustLrcOffset(dir); } });
            rows.push({ label: t('lrcSize'), sub: t('lrcSizeSub'), value: lyricsSizeLabel(), kind: 'value', change: cycleLyricsSize });
            rows.push({ label: t('plainLrcSpeed'), sub: t('plainLrcSpeedSub'), value: plainLrcSpeedLabel(), kind: 'value', change: cyclePlainLrcSpeed });
            rows.push({ label: t('vocal'), sub: t('vocalSub'), on: vocalEnabled(), kind: 'toggle', change: function () { setVocal(!vocalEnabled()); } });
            rows.push({ label: t('vocalMode'), sub: t('vocalModeSub'), value: vocalModeLabel(), kind: 'value', change: cycleVocalMode });
            rows.push({ label: t('vocalStr'), sub: t('vocalStrSub'), value: Math.round(vocalStrength() * 100) + '%', kind: 'value', change: cycleVocalStrength });
            rows.push({ label: t('mic'), sub: t('micSub'), on: micEnabled(), kind: 'toggle', change: function () { setMic(!micEnabled()); } });
            rows.push({ label: t('micVol'), sub: t('micVolSub'), value: Math.round(micGainValue() * 100) + '%', kind: 'value', change: cycleMicGain });
            rows.push({ label: t('micEcho'), sub: t('micEchoSub'), on: micEchoEnabled(), kind: 'toggle', change: function () { setMicEcho(!micEchoEnabled()); } });
        } else if (id === 'look') {
            rows.push({ label: t('clock'), sub: t('clockSub'), on: clockEnabled(), kind: 'toggle', change: function () { setClockEnabled(!clockEnabled()); } });
            rows.push({ label: t('dim'), sub: t('dimSub'), value: dimLevel() > 0 ? dimLevel() + '%' : t('off'), kind: 'value', change: cycleDim });
            rows.push({ label: t('language'), sub: t('langSub'), value: LANG_LABELS[lang()] || 'Indonesia', kind: 'value', change: cycleLang });
            rows.push({ label: t('menuBg'), sub: t('menuBgSub'), value: menuBgLabel(), kind: 'value', change: cycleMenuBg });
            rows.push({ label: t('menuTextSize'), sub: t('menuTextSizeSub'), value: menuTextSizeLabel(), kind: 'value', change: cycleMenuTextSize });
            rows.push({ label: t('menuAccent'), sub: t('menuAccentSub'), value: menuAccentLabel(), kind: 'value', change: cycleMenuAccent });
            rows.push({ label: t('miniProg'), sub: t('miniProgSub'), on: miniProgEnabled(), kind: 'toggle', change: function () { setMiniProgEnabled(!miniProgEnabled()); } });
            rows.push({ label: t('cleanWatch'), sub: t('cleanWatchSub'), on: cleanWatchEnabled(), kind: 'toggle', change: function () { setCleanWatchEnabled(!cleanWatchEnabled()); } });
            rows.push({ label: t('fadeFx'), sub: t('fadeFxSub'), on: fadeFxEnabled(), kind: 'toggle', change: function () { setFadeFxEnabled(!fadeFxEnabled()); } });
            rows.push({ label: t('thumbQuality'), sub: t('thumbQualitySub'), value: thumbQualityLabel(thumbQuality()), kind: 'value', change: function (dir) { cycleThumbQuality(dir); reapplyThumbs(); } });
        } else if (id === 'shorts') {
            var sd = shortsDiagInfo();
            rows.push({ label: t('shortsShow'), sub: t('shortsShowSub'), on: shortsEnabled(), kind: 'toggle', change: function () { setShortsEnabled(!shortsEnabled()); } });
            rows.push({ label: t('shortsDiag'), sub: (sd.clientName || '-') + ' ' + (sd.clientVersion || ''), value: sd.isShorts ? 'SHORTS' : (sd.isWatch ? 'WATCH' : 'BROWSE'), kind: 'info' });
        } else if (id === 'system') {
            rows.push({ label: t('checkUpdate'), sub: t('checkUpdateSub'), value: 'v' + APP_VERSION, kind: 'action', change: checkForUpdates });
            rows.push({ label: t('perfMode'), sub: t('perfModeSub'), value: perfModeLabel(), kind: 'value', change: cyclePerfMode });
            rows.push({ label: t('memClean'), sub: t('memCleanSub'), on: memCleanEnabled(), kind: 'toggle', change: function () { setMemCleanEnabled(!memCleanEnabled()); } });
            rows.push({ label: t('memCleanRun'), sub: t('memCleanRunSub'), value: '\u25b8', kind: 'action', change: function () { runMemoryClean(true); } });
            rows.push({ label: t('diagLog'), sub: t('diagLogSub'), value: __ytmodLogs.length + ' log', kind: 'action', change: function () { var txt = __ytmodLogs.length ? __ytmodLogs.slice(-3).join(' | ') : t('diagLogEmpty'); toast(txt.slice(0, 180)); } });
            rows.push({ label: t('diagLogClear'), sub: t('diagLogClearSub'), value: 'CLR', kind: 'action', change: function () { __ytmodLogs.length = 0; toast(t('diagLogCleared')); if (menuOpen()) renderMenu(); } });
            rows.push({ label: t('coffee'), sub: t('coffeeSub'), value: 'QR', kind: 'action', change: function () { showBmcQr(); } });
            var resetArmed = Date.now() < resetConfirmUntil;
            rows.push({ label: t('reset'), sub: resetArmed ? t('resetConfirm') : t('resetSub'), value: resetArmed ? 'OK?' : '', kind: 'action', danger: true, change: function () {
                if (Date.now() < resetConfirmUntil) {
                    resetConfirmUntil = 0;
                    resetSettings();
                } else {
                    resetConfirmUntil = Date.now() + 5000;
                    toast(t('resetConfirm'));
                }
            } });
        }
        return rows;
    }
    function categoryRows() {
        var rows = [];
        rows.push({
            label: '\u2039  ' + t('back'),
            sub: '',
            value: '',
            kind: 'back',
            change: function () {
                menuPage = 'main';
                menuIndex = 2;
                menuScrollY = 0;
                renderMenu();
            }
        });
        for (var i = 0; i < CATS.length; i++) {
            (function (cat) {
                rows.push({
                    label: catLabel(cat),
                    sub: t('category') + cat,
                    on: categoryEnabled(cat),
                    kind: 'toggle',
                    change: function () {
                        setCategoryEnabled(cat, !categoryEnabled(cat));
                        reloadSegments();
                    }
                });
            })(CATS[i]);
        }
        return rows;
    }
    function currentRows() {
        return menuPage === 'categories' ? categoryRows() : tabRows(menuTabs()[menuTab].id);
    }

    /* ---------- menu rendering ---------- */

    var menuHeadEl = null;
    var menuBottomEl = null;

    var BMC_OVERLAY_ID = 'ytmod-bmc-overlay';
    var BMC_QR_URL = 'https://raw.githubusercontent.com/arifstia/youtube-mod-rust/main/assets/buy-me-a-coffee.jpg';
    function bmcOpen() {
        return !!document.getElementById(BMC_OVERLAY_ID);
    }
    function closeBmcQr() {
        var el = document.getElementById(BMC_OVERLAY_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    function showBmcQr() {
        closeBmcQr();
        var ov = document.createElement('div');
        ov.id = BMC_OVERLAY_ID;
        ov.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483647;' +
            'display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.72);' +
            'font-family:SamsungOne,Roboto,Arial,Helvetica,sans-serif;';
        var card = document.createElement('div');
        card.setAttribute('dir', lang() === 'ar' ? 'rtl' : 'ltr');
        card.style.cssText = 'display:flex;flex-direction:column;align-items:center;text-align:center;' +
            'background:rgba(18,22,32,0.94);border:1px solid rgba(255,255,255,0.18);border-radius:24px;' +
            'padding:24px 28px 20px;max-width:380px;box-shadow:0 20px 60px rgba(0,0,0,0.55);';
        var title = document.createElement('div');
        title.textContent = t('coffee');
        title.style.cssText = 'font-size:21px;font-weight:700;color:#ffffff;margin-bottom:14px;';
        var imgWrap = document.createElement('div');
        imgWrap.style.cssText = 'width:260px;height:260px;border-radius:16px;background:#ffffff;' +
            'padding:10px;display:flex;align-items:center;justify-content:center;overflow:hidden;';
        var img = document.createElement('img');
        img.alt = 'Buy Me a Coffee';
        img.src = BMC_QR_URL;
        img.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain;border-radius:8px;display:block;';
        img.onerror = function () {
            imgWrap.style.background = 'rgba(255,255,255,0.08)';
            imgWrap.textContent = t('coffeeErr');
            imgWrap.style.color = '#fecaca';
            imgWrap.style.fontSize = '14px';
            imgWrap.style.padding = '18px';
        };
        imgWrap.appendChild(img);
        var hint = document.createElement('div');
        hint.textContent = t('coffeeHint');
        hint.style.cssText = 'margin-top:14px;font-size:13px;color:rgba(255,255,255,0.78);line-height:1.35;';
        card.appendChild(title);
        card.appendChild(imgWrap);
        card.appendChild(hint);
        ov.appendChild(card);
        ov.addEventListener('click', function () { closeBmcQr(); });
        (document.body || document.documentElement).appendChild(ov);
    }

    function ensureMenu() {
        if (menuEl) return;
        menuEl = document.createElement('div');
        menuEl.id = MENU_ID;
        var shell = document.createElement('div');
        shell.className = 'm-shell';
        menuShellEl = shell;

        // Clean floating header matching One UI dark drawer
        menuHeadEl = document.createElement('div');
        menuHeadEl.className = 'm-head';
        var headLeft = document.createElement('div');
        headLeft.className = 'm-head-left';
        var brand = document.createElement('div');
        brand.className = 'm-brand';
        var ytWord = document.createElement('span');
        ytWord.className = 'm-brand-yt';
        ytWord.textContent = 'YouTube';
        menuTitleModEl = document.createElement('span');
        menuTitleModEl.className = 'm-brand-mod';
        menuTitleModEl.textContent = t('titleMod');
        var brandDot = document.createElement('span');
        brandDot.className = 'm-brand-dot';
        brand.appendChild(ytWord);
        brand.appendChild(menuTitleModEl);
        brand.appendChild(brandDot);

        var subRow = document.createElement('div');
        subRow.className = 'm-sub-row';
        var verPill = document.createElement('span');
        verPill.className = 'm-ver-pill';
        verPill.textContent = 'v' + APP_VERSION;
        menuSubEl = document.createElement('div');
        menuSubEl.className = 'm-sub';
        menuPosEl = document.createElement('div');
        menuPosEl.className = 'm-pos';
        subRow.appendChild(verPill);
        subRow.appendChild(menuSubEl);
        subRow.appendChild(menuPosEl);

        headLeft.appendChild(brand);
        headLeft.appendChild(subRow);
        menuTitleEl = headLeft;

        var closeBtn = document.createElement('div');
        closeBtn.className = 'm-close-btn';
        closeBtn.textContent = '\u2715';
        closeBtn.addEventListener('click', function () {
            closeMenu();
        });

        menuHeadEl.appendChild(headLeft);
        menuHeadEl.appendChild(closeBtn);

        // Main scrollable card list
        var main = document.createElement('div');
        main.className = 'm-main';
        menuMainEl = main;
        menuCrumbEl = document.createElement('div');
        menuCrumbEl.className = 'm-crumb';
        var crumbArr = document.createElement('span');
        crumbArr.className = 'm-crumb-arr';
        crumbArr.textContent = '\u2039';
        menuCrumbTxtEl = document.createElement('span');
        menuCrumbEl.appendChild(crumbArr);
        menuCrumbEl.appendChild(menuCrumbTxtEl);
        menuCrumbEl.addEventListener('click', function () {
            if (menuPage === 'categories') menuBack();
        });
        main.appendChild(menuCrumbEl);

        var listWrap = document.createElement('div');
        listWrap.className = 'm-list-wrap';
        menuListEl = document.createElement('div');
        menuListEl.className = 'm-list';
        menuTrackEl = document.createElement('div');
        menuTrackEl.className = 'm-track';
        menuListEl.appendChild(menuTrackEl);
        menuBarEl = document.createElement('div');
        menuBarEl.className = 'm-scrollbar';
        menuThumbEl = document.createElement('div');
        menuThumbEl.className = 'm-thumb';
        menuBarEl.appendChild(menuThumbEl);
        listWrap.appendChild(menuListEl);
        listWrap.appendChild(menuBarEl);
        main.appendChild(listWrap);

        // Bottom 6-tab navigation bar + subtle gesture pill
        menuBottomEl = document.createElement('div');
        menuBottomEl.className = 'm-bottom';
        menuTabsEl = document.createElement('div');
        menuTabsEl.className = 'm-tabs';
        menuHintEl = document.createElement('div');
        menuHintEl.className = 'm-hint';
        var creditEl = document.createElement('div');
        creditEl.className = 'm-credit';
        creditEl.textContent = 'by:ar_sep \u00b7 v' + APP_VERSION;
        var gesture = document.createElement('div');
        gesture.className = 'm-gesture';
        menuBottomEl.appendChild(menuTabsEl);
        menuBottomEl.appendChild(menuHintEl);
        menuBottomEl.appendChild(creditEl);
        menuBottomEl.appendChild(gesture);

        shell.appendChild(menuHeadEl);
        shell.appendChild(main);
        shell.appendChild(menuBottomEl);
        menuEl.appendChild(shell);
        menuEl.addEventListener('click', function (evt) {
            if (evt && evt.target === menuEl) closeMenu();
        });
        (document.body || document.documentElement).appendChild(menuEl);
    }

    function renderMenu() {
        ensureMenu();
        var tabs = menuTabs();
        var ac = activeCount();
        if (menuShellEl) menuShellEl.setAttribute('dir', lang() === 'ar' ? 'rtl' : 'ltr');
        if (menuTitleModEl) menuTitleModEl.textContent = t('titleMod');
        if (menuSubEl) menuSubEl.textContent = ac + ' ' + t('activeFeatures');
        menuTabsEl.className = 'm-tabs' + (menuPage === 'categories' ? ' is-sub' : '');
        menuTabsEl.textContent = '';
        for (var i = 0; i < tabs.length; i++) {
            var tb = document.createElement('div');
            tb.className = 'mtab' + (i === menuTab ? ' sel' : '') + (menuFocus === 'side' && menuPage === 'main' && i === menuTab ? ' focus' : '');
            var icoEl = document.createElement('span');
            icoEl.className = 'mtab-ico';
            icoEl.textContent = tabs[i].icon || '';
            var lblEl = document.createElement('span');
            lblEl.className = 'mtab-txt';
            lblEl.textContent = tabs[i].label;
            tb.appendChild(icoEl);
            tb.appendChild(lblEl);
            (function (tabIdx) {
                tb.addEventListener('click', function () {
                    resetConfirmUntil = 0;
                    menuPage = 'main';
                    menuTab = tabIdx;
                    menuIndex = 0;
                    menuScrollY = 0;
                    menuFocus = 'content';
                    renderMenu();
                });
            })(i);
            menuTabsEl.appendChild(tb);
        }
        if (menuCrumbEl && menuCrumbTxtEl) {
            if (menuPage === 'categories') {
                menuCrumbTxtEl.textContent = t('categories');
                menuCrumbEl.style.display = 'flex';
            } else {
                menuCrumbEl.style.display = 'none';
            }
        }
        var rows = currentRows();
        if (menuIndex >= rows.length) menuIndex = rows.length - 1;
        if (menuIndex < 0) menuIndex = 0;
        if (menuPosEl) {
            if (menuFocus === 'content' && rows.length > 0) {
                menuPosEl.textContent = (menuIndex + 1) + '/' + rows.length;
                menuPosEl.style.display = 'block';
            } else {
                menuPosEl.style.display = 'none';
            }
        }
        menuTrackEl.textContent = '';
        for (var j = 0; j < rows.length; j++) {
            var row = rows[j];
            var card = document.createElement('div');
            card.className = 'mcard' + (row.danger ? ' danger' : '') + (row.kind === 'info' ? ' info' : '') + (row.kind === 'back' ? ' back-row' : '') + (menuFocus === 'content' && j === menuIndex ? ' sel' : '');
            (function (rowIdx, rowObj) {
                card.addEventListener('click', function () {
                    menuFocus = 'content';
                    menuIndex = rowIdx;
                    if (!rowObj || rowObj.kind === 'info') {
                        resetConfirmUntil = 0;
                        renderMenu();
                        return;
                    }
                    if (!rowObj.danger) resetConfirmUntil = 0;
                    if (rowObj.change) rowObj.change(1);
                    if (menuOpen()) renderMenu();
                });
            })(j, row);
            var text = document.createElement('div');
            text.className = 'mtext';
            var tt = document.createElement('div');
            tt.className = 'mtitle';
            tt.textContent = row.label;
            text.appendChild(tt);
            if (row.sub) {
                var sd = document.createElement('div');
                sd.className = 'msub';
                sd.textContent = row.sub;
                text.appendChild(sd);
            }
            card.appendChild(text);
            if (row.kind === 'toggle') {
                var sw = document.createElement('span');
                sw.className = 'msw' + (row.on ? ' on' : '');
                var kn = document.createElement('span');
                kn.className = 'mknob';
                sw.appendChild(kn);
                card.appendChild(sw);
            } else if (row.kind === 'value' && row.value) {
                var pill = document.createElement('span');
                pill.className = 'mval-pill';
                var al = document.createElement('span');
                al.className = 'marr';
                al.textContent = '\u25c2';
                var vt = document.createElement('span');
                vt.textContent = row.value;
                var ar = document.createElement('span');
                ar.className = 'marr';
                ar.textContent = '\u25b8';
                pill.appendChild(al);
                pill.appendChild(vt);
                pill.appendChild(ar);
                card.appendChild(pill);
            } else if (row.kind === 'submenu' && row.value) {
                var chev = document.createElement('span');
                chev.className = 'mval mchev';
                chev.textContent = '\u203a';
                card.appendChild(chev);
            } else if (row.value) {
                var val = document.createElement('span');
                val.className = 'mval';
                val.textContent = row.value;
                card.appendChild(val);
            }
            menuTrackEl.appendChild(card);
        }
        menuHintEl.textContent = menuPage === 'categories' ? t('hintBack') : t('hint');
        scrollSelectedCard();
        if (scrollTimer) clearTimeout(scrollTimer);
        scrollTimer = setTimeout(function () {
            scrollTimer = null;
            if (menuOpen()) scrollSelectedCard();
        }, 80);
    }

    var scrollTimer = null;
    function scrollSelectedCard() {
        if (!menuListEl || !menuTrackEl) return;
        var shellH = menuShellEl ? (menuShellEl.clientHeight || 0) : 0;
        var headH = menuHeadEl ? (menuHeadEl.offsetHeight || 72) : 72;
        var botH = menuBottomEl ? (menuBottomEl.offsetHeight || 86) : 86;
        var crumbH = (menuCrumbEl && menuCrumbEl.style.display !== 'none') ? (menuCrumbEl.offsetHeight || 0) + 8 : 0;
        var maxViewH = shellH > 0 ? Math.max(60, shellH - headH - botH - crumbH - 22) : 0;
        var viewH = menuListEl.clientHeight || 0;
        if (maxViewH > 0 && (viewH <= 0 || viewH > maxViewH)) {
            viewH = maxViewH;
        }
        var contentH = menuTrackEl.offsetHeight || menuTrackEl.scrollHeight || 0;
        var maxScroll = Math.max(0, contentH - viewH);
        if (menuFocus !== 'content') {
            menuScrollY = 0;
        } else {
            var sel = menuTrackEl.children[menuIndex];
            if (sel && viewH > 0) {
                var top = sel.offsetTop;
                var bot = top + sel.offsetHeight;
                if (top < menuScrollY) {
                    menuScrollY = Math.max(0, top - 4);
                } else if (bot > menuScrollY + viewH - 6) {
                    menuScrollY = bot - viewH + 14;
                }
            }
        }
        if (menuScrollY > maxScroll) menuScrollY = maxScroll;
        if (menuScrollY < 0) menuScrollY = 0;
        var tf = 'translateY(' + (-menuScrollY) + 'px)';
        menuTrackEl.style.webkitTransform = tf;
        menuTrackEl.style.transform = tf;
        if (menuBarEl && menuThumbEl) {
            if (maxScroll > 2 && viewH > 0 && contentH > 0) {
                var barH = Math.max(20, viewH - 10);
                var thumbH = Math.max(24, Math.min(barH, Math.round(barH * (viewH / contentH))));
                var thumbTop = Math.round((menuScrollY / maxScroll) * Math.max(0, barH - thumbH));
                menuBarEl.style.display = 'block';
                menuThumbEl.style.height = thumbH + 'px';
                menuThumbEl.style.top = thumbTop + 'px';
            } else {
                menuBarEl.style.display = 'none';
            }
        }
    }

    function menuOpen() {
        return !!(menuEl && menuEl.style.display !== 'none');
    }
    function openMenu() {
        ensureMenu();
        applyVisualMods();
        if (menuCloseTimer) { clearTimeout(menuCloseTimer); menuCloseTimer = null; }
        var tabLen = menuTabs().length;
        menuPage = 'main';
        if (menuTab < 0 || menuTab >= tabLen) menuTab = 0;
        if (menuIndex < 0) menuIndex = 0;
        resetConfirmUntil = 0;
        menuEl.style.display = 'flex';
        var curRows = currentRows();
        if (menuIndex >= curRows.length) menuIndex = Math.max(0, curRows.length - 1);
        if (menuFocus !== 'content') menuFocus = 'side';
        renderMenu();
        if (fadeFxEnabled()) {
            setTimeout(function () {
                if (menuEl) menuEl.classList.add('ytmod-open');
            }, 16);
        } else {
            menuEl.classList.add('ytmod-open');
        }
    }
    function closeMenu() {
        if (!menuEl) return;
        resetConfirmUntil = 0;
        if (menuCloseTimer) { clearTimeout(menuCloseTimer); menuCloseTimer = null; }
        if (fadeFxEnabled()) {
            menuEl.classList.remove('ytmod-open');
            menuCloseTimer = setTimeout(function () {
                if (menuEl) menuEl.style.display = 'none';
                menuCloseTimer = null;
            }, 250);
        } else {
            menuEl.classList.remove('ytmod-open');
            menuEl.style.display = 'none';
        }
    }
    function menuMove(delta) {
        resetConfirmUntil = 0;
        if (menuFocus === 'side' && menuPage === 'main') {
            var n = menuTabs().length;
            menuTab = (menuTab + delta + n) % n;
            menuIndex = 0;
            menuScrollY = 0;
        } else {
            var len = currentRows().length;
            if (!len) return;
            if (menuPage === 'main' && delta === 1 && menuIndex === len - 1) {
                menuFocus = 'side';
                menuScrollY = 0;
            } else if (delta > 1 || delta < -1) {
                menuIndex = Math.max(0, Math.min(len - 1, menuIndex + delta));
            } else {
                menuIndex = (menuIndex + delta + len) % len;
            }
        }
        renderMenu();
    }
    function menuChange(dir, isEnter) {
        if (menuFocus === 'side') {
            resetConfirmUntil = 0;
            menuFocus = 'content';
            menuIndex = 0;
            renderMenu();
            return;
        }
        var rows = currentRows();
        var row = rows[menuIndex];
        if (!row || !row.change) return;
        if (row.kind === 'back') {
            resetConfirmUntil = 0;
            row.change(dir);
            return;
        }
        if (row.danger && !isEnter) return;
        if (!row.danger) resetConfirmUntil = 0;
        if (dir < 0 && row.kind !== 'toggle' && row.kind !== 'value') return;
        row.change(dir);
        if (menuOpen()) renderMenu();
    }
    function menuBack() {
        resetConfirmUntil = 0;
        if (menuPage === 'categories') {
            menuPage = 'main';
            menuIndex = 2;
            menuScrollY = 0;
            renderMenu();
            return;
        }
        if (menuFocus === 'content') {
            menuFocus = 'side';
            renderMenu();
            return;
        }
        closeMenu();
    }
    function consume(evt) {
        menuGuardUntil = Date.now() + 400;
        evt.preventDefault();
        evt.stopPropagation();
        if (evt.stopImmediatePropagation) evt.stopImmediatePropagation();
    }

    function dispatchKey(code, keyName, codeName) {
        try {
            var target = document.activeElement || document.body || window;
            var mk = function (type) {
                var ev;
                try {
                    ev = new KeyboardEvent(type, { key: keyName, code: codeName, keyCode: code, which: code, bubbles: true, cancelable: true });
                } catch (_) {
                    ev = document.createEvent('Event');
                    ev.initEvent(type, true, true);
                }
                try { Object.defineProperty(ev, 'keyCode', { value: code }); } catch (_) {}
                try { Object.defineProperty(ev, 'which', { value: code }); } catch (_) {}
                ev.__ytmodSynthetic = true;
                return ev;
            };
            target.dispatchEvent(mk('keydown'));
            setTimeout(function () { try { target.dispatchEvent(mk('keyup')); } catch (_) {} }, 30);
        } catch (_) {}
    }

    window.addEventListener('keydown', function (evt) {
        if (evt.__ytmodSynthetic) return;
        var code = evt.keyCode;
        if (bmcOpen()) {
            if (code === KEY_ENTER || code === KEY_BACK || code === KEY_ESC || code === KEY_YELLOW) {
                closeBmcQr();
            }
            consume(evt);
            return;
        }
        if (code === KEY_YELLOW) {
            if (!once(KEY_YELLOW)) {
                consume(evt);
                return;
            }
            if (menuOpen()) closeMenu();
            else openMenu();
            consume(evt);
            return;
        }
        if (!menuOpen()) {
            // Pada mode UA Cobalt di Tizen, keyCode 10009 (Return/Back) sering diabaikan.
            // Teruskan sebagai Escape (27) agar navigasi Kembali YouTube TV tetap berfungsi.
            if (code === KEY_BACK) {
                evt.preventDefault();
                evt.stopPropagation();
                if (evt.stopImmediatePropagation) evt.stopImmediatePropagation();
                dispatchKey(KEY_ESC, 'Escape', 'Escape');
            }
            return;
        }
        if (menuFocus === 'side' && menuPage === 'main') {
            if (code === KEY_LEFT) menuMove(-1);
            else if (code === KEY_RIGHT) menuMove(1);
            else if (code === KEY_UP) {
                var upRows = currentRows();
                menuFocus = 'content';
                menuIndex = upRows.length > 0 ? upRows.length - 1 : 0;
                menuScrollY = 0;
                renderMenu();
            } else if (code === KEY_DOWN) {
                // Already on the bottom tab bar
            } else if (code === KEY_ENTER) {
                menuFocus = 'content';
                menuIndex = 0;
                menuScrollY = 0;
                renderMenu();
            } else if (code === KEY_BACK || code === KEY_ESC) {
                menuBack();
            }
        } else {
            if (code === KEY_UP) menuMove(-1);
            else if (code === KEY_DOWN) menuMove(1);
            else if (code === KEY_CH_UP || code === KEY_PAGE_UP) menuMove(-4);
            else if (code === KEY_CH_DOWN || code === KEY_PAGE_DOWN) menuMove(4);
            else if (code === KEY_LEFT) menuChange(-1, false);
            else if (code === KEY_RIGHT) menuChange(1, false);
            else if (code === KEY_ENTER) menuChange(1, true);
            else if (code === KEY_BACK || code === KEY_ESC) menuBack();
        }
        consume(evt);
    }, true);

    // Swallow the matching keyup right after the menu handled a key, so
    // YouTube does not act on it behind the overlay.
    window.addEventListener('keyup', function (evt) {
        if (menuOpen() || Date.now() < menuGuardUntil) {
            evt.stopPropagation();
            if (evt.stopImmediatePropagation) evt.stopImmediatePropagation();
        }
    }, true);

    /* ---------- entri menu di Setelan YouTube ---------- */

    // Tambahkan kategori "YouTube Mod" ke data Setelan YouTube (lewat patch
    // JSON.parse), lalu tangkap aksinya di resolveCommand milik aplikasi.
    var SETTINGS_ACTION = 'YTMD_SETTINGS_SHOW';

    function settingsCategory() {
        return {
            settingCategoryCollectionRenderer: {
                items: [{
                    settingActionRenderer: {
                        title: { runs: [{ text: 'YouTube Mod' }] },
                        serviceEndpoint: {
                            customAction: { action: SETTINGS_ACTION, parameters: [] }
                        },
                        summary: { runs: [{ text: t('modSummary') }] },
                        trackingParams: 'null',
                        actionLabel: { runs: [{ text: 'YouTube Mod' }] },
                        itemId: 'ytmod_settings_open',
                        thumbnail: {
                            thumbnails: [{
                                url: 'https://raw.githubusercontent.com/arifstia/youtube-mod-rust/main/icon.png'
                            }]
                        }
                    }
                }],
                categoryId: 'ytmod_category',
                focused: false,
                trackingParams: 'null'
            }
        };
    }

    function patchSettings(obj) {
        if (!obj || typeof obj !== 'object' || !Array.isArray(obj.items)) return;
        var hasCategory = false;
        for (var i = 0; i < obj.items.length; i++) {
            var it = obj.items[i];
            var sc = it && it.settingCategoryCollectionRenderer;
            if (!sc) continue;
            hasCategory = true;
            if (sc.categoryId === 'ytmod_category') return;
        }
        if (!hasCategory) return;
        try {
            obj.items.unshift(settingsCategory());
            window.__ytmodSettingsInjected = (window.__ytmodSettingsInjected || 0) + 1;
        } catch (_) {}
    }

    if (!JSON.parse.__ytmodSettings) {
        var prevParse = JSON.parse;
        var AD_BADGE_RE = /(?:^|[\s\u00b7\u2022|])(?:bersponsor|sponsored)(?:$|[\s\u00b7\u2022|])|tekan lama untuk opsi iklan|long press for ad options/i;
        var AD_URL_RE = /googleadservices\.com|doubleclick\.net|\/pagead\/|aboutThisAd|yt\.be\/qr\//i;
        function hasAdSignal(obj, d) {
            if (!obj || d > 5) return false;
            if (typeof obj === 'string') {
                if (obj.length > 260) return false;
                return AD_BADGE_RE.test(obj) || AD_URL_RE.test(obj);
            }
            if (typeof obj !== 'object') return false;
            if (obj.isAd === true || obj.adClientParams || obj.adLoggingData || obj.adMetadata || obj.aboutThisAdEndpoint || obj.adInfo) return true;
            if (obj.contentType === 'TILE_CONTENT_TYPE_AD') return true;
            if (Array.isArray(obj)) {
                for (var i = 0; i < obj.length && i < 12; i++) {
                    if (hasAdSignal(obj[i], d + 1)) return true;
                }
                return false;
            }
            var keys = ['metadata', 'tileMetadataRenderer', 'lines', 'lineRenderer', 'items', 'badges', 'metadataBadgeRenderer', 'label', 'text', 'simpleText', 'runs', 'byline', 'longBylineText', 'shortBylineText', 'badge', 'adBadge', 'overlays', 'onSelectCommand', 'command', 'navigationEndpoint', 'urlEndpoint', 'aboutThisAd', 'rendererContext', 'accessibilityContext', 'tileRenderer'];
            for (var k = 0; k < keys.length; k++) {
                var val = obj[keys[k]];
                if (val !== undefined && val !== null && hasAdSignal(val, d + 1)) return true;
            }
            return false;
        }
        function isAdObject(obj) {
            if (!obj || typeof obj !== 'object') return false;
            if (obj.isAd === true || obj.adClientParams || obj.adLoggingData || obj.adMetadata || obj.aboutThisAdEndpoint) return true;
            if (obj.adSlotRenderer || obj.inFeedAdLayoutRenderer || obj.promotedSparklesWebRenderer ||
                obj.adPlacementRenderer || obj.promotedVideoRenderer || obj.compactPromotedVideoRenderer ||
                obj.displayAdRenderer || obj.brandVideoSingletonRenderer || obj.brandVideoShelfRenderer ||
                obj.feedAdMetadataViewModel || obj.tileAdMetadataRenderer || obj.actionCompanionAdRenderer ||
                obj.linearAdSequenceRenderer || obj.sparkleAdRenderer || obj.mastheadAdRenderer ||
                obj.statementBannerRenderer || obj.fullWidthSquareImageLayoutRenderer || obj.gridPromotedVideoRenderer) return true;
            var cmd = obj.command;
            if (cmd && cmd.reelWatchEndpoint && (cmd.reelWatchEndpoint.adClientParams || cmd.reelWatchEndpoint.adLoggingData)) return true;
            var pr = obj.playerResponse;
            if (pr && (pr.adPlacements && pr.adPlacements.length || pr.adSlots && pr.adSlots.length)) return true;
            if (obj.tileRenderer && hasAdSignal(obj.tileRenderer, 0)) return true;
            if (obj.compactVideoRenderer && hasAdSignal(obj.compactVideoRenderer, 0)) return true;
            if (obj.richItemRenderer && hasAdSignal(obj.richItemRenderer, 0)) return true;
            if (obj.gridVideoRenderer && hasAdSignal(obj.gridVideoRenderer, 0)) return true;
            if (obj.videoRenderer && hasAdSignal(obj.videoRenderer, 0)) return true;
            if (obj.contentType === 'TILE_CONTENT_TYPE_AD') return true;
            return false;
        }
        function isShortsObject(obj) {
            if (!obj || typeof obj !== 'object') return false;
            if (obj.reelShelfRenderer || obj.shortsLockupViewModel || obj.reelItemRenderer || obj.shortsShelfRenderer) return true;
            var pb = obj.pivotBarItemRenderer;
            if (pb && (pb.pivotIdentifier === 'FEshorts' || (pb.navigationEndpoint && pb.navigationEndpoint.browseEndpoint && pb.navigationEndpoint.browseEndpoint.browseId === 'FEshorts'))) return true;
            var ge = obj.guideEntryRenderer;
            if (ge) {
                var bid = ge.navigationEndpoint && ge.navigationEndpoint.browseEndpoint && ge.navigationEndpoint.browseEndpoint.browseId;
                var eid = ge.entryData && ge.entryData.guideEntryData && ge.entryData.guideEntryData.guideEntryId;
                var txt = ge.formattedTitle && (ge.formattedTitle.simpleText || (ge.formattedTitle.runs && ge.formattedTitle.runs[0] && ge.formattedTitle.runs[0].text)) || '';
                if (bid === 'FEshorts' || eid === 'FEshorts' || String(txt).toLowerCase() === 'shorts') return true;
            }
            if (obj.browseId === 'FEshorts' || obj.guideEntryId === 'FEshorts') return true;
            return false;
        }
        function stripShortsAndAds(node, depth) {
            if (!node || typeof node !== 'object' || depth > 10) return;
            var blockAds = adBlockEnabled();
            var hideShorts = !shortsEnabled();
            if (!blockAds && !hideShorts) return;
            if (blockAds) {
                if (Array.isArray(node.adPlacements)) node.adPlacements = [];
                if (Array.isArray(node.adSlots)) node.adSlots = [];
                if (node.playerAds) node.playerAds = false;
                if (node.adBreakHeartbeatParams) node.adBreakHeartbeatParams = '';
                if (node.playerResponse && typeof node.playerResponse === 'object') {
                    if (Array.isArray(node.playerResponse.adPlacements)) node.playerResponse.adPlacements = [];
                    if (Array.isArray(node.playerResponse.adSlots)) node.playerResponse.adSlots = [];
                    if (node.playerResponse.playerAds) node.playerResponse.playerAds = false;
                }
                if (Array.isArray(node.entries)) {
                    node.entries = node.entries.filter(function (e) { return !isAdObject(e); });
                }
            }
            if (Array.isArray(node.entries)) {
                try { captureShortsEntries(node.entries); } catch (_) {}
            }
            var arrKeys = ['contents', 'items', 'tabs', 'guideSections', 'sections', 'tiles', 'continuationItems', 'onResponseReceivedActions', 'onResponseReceivedEndpoints'];
            for (var ak = 0; ak < arrKeys.length; ak++) {
                var arr = node[arrKeys[ak]];
                if (Array.isArray(arr)) {
                    node[arrKeys[ak]] = arr.filter(function (it) {
                        if (blockAds && isAdObject(it)) return false;
                        if (hideShorts && isShortsObject(it)) return false;
                        if (hideShopEnabled() && it && (it.shoppingOverlayRenderer || it.featuredProductBannerRenderer || it.productListRenderer || it.merchandiseShelfRenderer)) return false;
                        return true;
                    });
                    if (depth < 7) {
                        for (var i = 0; i < node[arrKeys[ak]].length && i < 60; i++) {
                            stripShortsAndAds(node[arrKeys[ak]][i], depth + 1);
                        }
                    }
                }
            }
            if (node.contents && !Array.isArray(node.contents)) stripShortsAndAds(node.contents, depth + 1);
            if (node.tvBrowseRenderer) stripShortsAndAds(node.tvBrowseRenderer, depth + 1);
            if (node.tvSurfaceContentRenderer) stripShortsAndAds(node.tvSurfaceContentRenderer, depth + 1);
            if (node.content && typeof node.content === 'object') stripShortsAndAds(node.content, depth + 1);
            if (node.sectionListRenderer) stripShortsAndAds(node.sectionListRenderer, depth + 1);
            if (node.horizontalListRenderer) stripShortsAndAds(node.horizontalListRenderer, depth + 1);
            if (node.gridRenderer) stripShortsAndAds(node.gridRenderer, depth + 1);
            if (node.itemSectionRenderer) stripShortsAndAds(node.itemSectionRenderer, depth + 1);
            if (node.richGridRenderer) stripShortsAndAds(node.richGridRenderer, depth + 1);
            if (node.twoColumnBrowseResultsRenderer) stripShortsAndAds(node.twoColumnBrowseResultsRenderer, depth + 1);
            if (node.singleColumnBrowseResultsRenderer) stripShortsAndAds(node.singleColumnBrowseResultsRenderer, depth + 1);
            if (node.shelfRenderer && node.shelfRenderer.content) stripShortsAndAds(node.shelfRenderer.content, depth + 1);
            if (node.tabRenderer && node.tabRenderer.content) stripShortsAndAds(node.tabRenderer.content, depth + 1);
            if (node.appendContinuationItemsAction) stripShortsAndAds(node.appendContinuationItemsAction, depth + 1);
            if (node.reloadContinuationItemsCommand) stripShortsAndAds(node.reloadContinuationItemsCommand, depth + 1);
        }
        var parseWrap = function () {
            var res = prevParse.apply(this, arguments);
            if (!res || typeof res !== 'object') return res;
            try {
                if (adBlockEnabled()) {
                    if (Array.isArray(res.adPlacements)) res.adPlacements = [];
                    if (Array.isArray(res.adSlots)) res.adSlots = [];
                    if (res.playerAds) res.playerAds = false;
                    if (res.adBreakHeartbeatParams) res.adBreakHeartbeatParams = '';
                    if (res.paidContentOverlay) res.paidContentOverlay = null;
                }
            } catch (_) {}
            try { patchSettings(res); } catch (_) {}
            try { stripShortsAndAds(res, 0); } catch (_) {}
            return res;
        };
        parseWrap.__ytmodSettings = true;
        window.__ytmodAdBlock = true;
        JSON.parse = parseWrap;
    }

    function commandAction(cmd) {
        if (!cmd || typeof cmd !== 'object') return null;
        if (cmd.customAction) return cmd.customAction.action;
        if (cmd.signalAction && cmd.signalAction.customAction) return cmd.signalAction.customAction.action;
        if (cmd.showEngagementPanelEndpoint && cmd.showEngagementPanelEndpoint.customAction) {
            return cmd.showEngagementPanelEndpoint.customAction.action;
        }
        if (cmd.playlistEditEndpoint && cmd.playlistEditEndpoint.customAction) {
            return cmd.playlistEditEndpoint.customAction.action;
        }
        return null;
    }

    var resolveTargets = [];
    var shortsQueue = [];
    var shortsQueueSeen = {};

    function captureShortsEntries(entries) {
        if (!Array.isArray(entries)) return;
        for (var i = 0; i < entries.length; i++) {
            var e = entries[i];
            if (!e || typeof e !== 'object') continue;
            if (e.isAd === true || e.adClientParams || e.adLoggingData || e.adSlotRenderer || (e.command && e.command.reelWatchEndpoint && (e.command.reelWatchEndpoint.adClientParams || e.command.reelWatchEndpoint.adLoggingData))) continue;
            var ep = (e.command && e.command.reelWatchEndpoint) || e.reelWatchEndpoint;
            if (!ep || !ep.videoId || !/^[A-Za-z0-9_-]{11}$/.test(ep.videoId)) continue;
            if (shortsQueueSeen[ep.videoId]) continue;
            shortsQueueSeen[ep.videoId] = true;
            shortsQueue.push(ep);
            if (shortsQueue.length > 150) {
                var old = shortsQueue.shift();
                if (old && old.videoId) delete shortsQueueSeen[old.videoId];
            }
        }
    }

    function callResolveCommand(cmd) {
        for (var i = 0; i < resolveTargets.length; i++) {
            var target = resolveTargets[i];
            if (!target || typeof target.resolveCommand !== 'function') continue;
            try {
                var ok = target.resolveCommand(cmd);
                if (ok !== false) return true;
            } catch (_) {}
        }
        return false;
    }

    function patchResolve() {
        var root = window._yttv;
        if (!root) return;
        for (var key in root) {
            var ent = root[key];
            if (!ent || !ent.instance || typeof ent.instance.resolveCommand !== 'function') continue;
            if (resolveTargets.indexOf(ent.instance) < 0) resolveTargets.push(ent.instance);
            var cur = ent.instance.resolveCommand;
            if (cur.__ytmodResolve) continue;
            (function (target, orig) {
                var wrap = function (cmd) {
                    if (commandAction(cmd) === SETTINGS_ACTION) {
                        openMenu();
                        return true;
                    }
                    try {
                        if (cmd && cmd.reelWatchEndpoint && cmd.reelWatchEndpoint.videoId) {
                            captureShortsEntries([{ reelWatchEndpoint: cmd.reelWatchEndpoint }]);
                        }
                    } catch (_) {}
                    return orig.apply(this, arguments);
                };
                wrap.__ytmodResolve = true;
                target.resolveCommand = wrap;
            })(ent.instance, cur);
        }
    }
    __ytmodEvery('resolve', patchResolve, 2000);
    patchResolve();

    /* ---------- stop playback after leaving the watch page ---------- */

    // YouTube TV can leave the video playing (audio in the background) when
    // the user goes back to browse. Pause every video shortly after the watch
    // page is gone, for a few seconds, so late/replacement elements are caught.
    var nonWatchSince = 0;
    var pauseUntil = 0;
    function isShortsPage() {
        var h = (location.hash || '').toLowerCase();
        if (h.indexOf('shorts') >= 0 || h.indexOf('reel') >= 0) return true;
        var body = document.body;
        if (body && body.classList) {
            var cls = String(body.className || '').toLowerCase();
            if (cls.indexOf('shorts') >= 0 || cls.indexOf('reel') >= 0) return true;
        }
        try {
            if (document.querySelector('ytlr-reel-player, ytlr-shorts-player, ytlr-reel-video-renderer, [is-shorts]')) return true;
        } catch (_) {}
        return false;
    }
    function shortsDiagInfo() {
        var clientName = '-';
        var clientVer = '-';
        var hl = '-';
        var gl = '-';
        try {
            var d = window.ytcfg && window.ytcfg.data_;
            if (d) {
                if (d.INNERTUBE_CLIENT_NAME) clientName = String(d.INNERTUBE_CLIENT_NAME);
                if (d.INNERTUBE_CLIENT_VERSION) clientVer = String(d.INNERTUBE_CLIENT_VERSION);
                if (d.HL) hl = String(d.HL);
                if (d.GL) gl = String(d.GL);
            }
        } catch (_) {}
        var ua = '';
        try { ua = String(navigator.userAgent || ''); } catch (_) {}
        var bodyCls = '';
        try { bodyCls = document.body ? String(document.body.className || '') : ''; } catch (_) {}
        var isWatchNow = !!(document.body && document.body.classList && document.body.classList.contains('WEB_PAGE_TYPE_WATCH'));
        return {
            clientName: clientName,
            clientVersion: clientVer,
            hl: hl,
            gl: gl,
            hash: String(location.hash || ''),
            isWatch: isWatchNow,
            isShorts: isShortsPage(),
            bodyClass: bodyCls,
            userAgent: ua
        };
    }
    function openShortsTest() {
        closeMenu();
        try {
            if (location.hash !== '#/shorts') {
                location.hash = '#/shorts';
            }
            toast(t('shortsOpening'));
        } catch (_) {
            toast(t('shortsFailed'));
        }
    }

    function pageTick() {
        var body = document.body;
        var isWatch = !!(body && body.classList && body.classList.contains('WEB_PAGE_TYPE_WATCH'));
        if (isWatch || isShortsPage()) {
            nonWatchSince = 0;
            pauseUntil = 0;
            return;
        }
        if (!nonWatchSince) nonWatchSince = Date.now();
        if (Date.now() - nonWatchSince < 1200) return;
        // Detached media elements stay paused for good; elements still in the
        // page are caught for a few seconds in case YouTube creates a new one.
        var i;
        for (i = 0; i < mediaSeen.length; i++) {
            try { if (!mediaSeen[i].paused) mediaSeen[i].pause(); } catch (_) {}
        }
        if (!pauseUntil) pauseUntil = Date.now() + 8000;
        if (Date.now() > pauseUntil) return;
        var vids = document.querySelectorAll('video, audio');
        for (i = 0; i < vids.length; i++) {
            try { if (!vids[i].paused) vids[i].pause(); } catch (_) {}
        }
    }
    __ytmodEvery('page', pageTick, 500);

    /* ---------- Shorts ad auto-skip & Browse ad hide (tanpa auto-scroll) ---------- */

    var lastShortsAdSkipAt = 0;

    function isVerticalShortVideo(v) {
        if (!v || !v.videoWidth || !v.videoHeight) return false;
        return v.videoHeight > v.videoWidth && isFinite(v.duration) && v.duration > 0 && v.duration <= 185;
    }

    function isActiveShortsContext(v) {
        if (isShortsPage()) return true;
        var vid = karaokeVideoId();
        if (vid && shortsQueueSeen[vid]) return true;
        if (v && isVerticalShortVideo(v)) return true;
        return false;
    }

    function activePlayingVideo() {
        var vids = document.querySelectorAll('video');
        var best = null;
        for (var i = 0; i < vids.length; i++) {
            var el = vids[i];
            if (!el || el.readyState < 1 || !isFinite(el.duration) || el.duration <= 0) continue;
            if (!el.paused && el.videoWidth > 0 && el.videoHeight > 0) return el;
            if (!best && el.videoWidth > 0 && el.videoHeight > 0) best = el;
        }
        return best || vids[0] || null;
    }

    var DOM_AD_TEXT_RE = /(?:^|[\s\u00b7\u2022|])(?:bersponsor|sponsored)\s*[\u00b7\u2022]|tekan lama untuk opsi iklan|long press for ad options/i;
    var lastBrowseAdCheckAt = 0;
    var lastSidebarCollapseAt = 0;
    var lastShortsPrefState = null;

    function hasVisibleSponsoredBadge() {
        try {
            var nodes = document.querySelectorAll('yt-formatted-string, span');
            var checked = 0;
            for (var i = 0; i < nodes.length && checked < 250; i++) {
                var el = nodes[i];
                if (el.children && el.children.length > 2) continue;
                var txt = (el.textContent || '').trim();
                if (!txt || txt.length > 120) continue;
                if (txt === 'Bersponsor' || txt === 'Sponsored' || DOM_AD_TEXT_RE.test(txt)) {
                    if (el.offsetParent === null) continue;
                    var rect = el.getBoundingClientRect();
                    if (rect && rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight) {
                        return true;
                    }
                }
                checked++;
            }
        } catch (_) {}
        return false;
    }

    function hideBrowseAdTiles() {
        if (!adBlockEnabled()) return;
        var now = Date.now();
        if (now - lastBrowseAdCheckAt < 2000) return;
        lastBrowseAdCheckAt = now;
        try {
            var cards = document.querySelectorAll('ytlr-tile-renderer, ytlr-compact-video-renderer, ytlr-feed-nudge-renderer, ytlr-video-card-renderer');
            for (var c = 0; c < cards.length; c++) {
                var card = cards[c];
                if (!card || (card.style && card.style.display === 'none')) continue;
                var ct = card.textContent || '';
                if (card.__ytmodAdLen === ct.length) continue;
                card.__ytmodAdLen = ct.length;
                if (ct && (DOM_AD_TEXT_RE.test(ct) || /(?:^|\n)\s*(?:Bersponsor|Sponsored)\s*(?:\n|$)/.test(ct))) {
                    card.style.setProperty('display', 'none', 'important');
                }
            }
        } catch (_) {}
    }

    function collapseShortsSidebarGap() {
        var curShorts = shortsEnabled();
        var now = Date.now();
        if (curShorts) {
            if (lastShortsPrefState === curShorts) return;
            lastShortsPrefState = curShorts;
            var old = document.querySelectorAll('.ytmod-shorts-collapsed');
            for (var r = 0; r < old.length; r++) {
                old[r].classList.remove('ytmod-shorts-collapsed');
            }
            var shifted = document.querySelectorAll('.ytmod-shorts-shifted');
            for (var s = 0; s < shifted.length; s++) {
                shifted[s].classList.remove('ytmod-shorts-shifted');
                shifted[s].style.marginTop = '';
                shifted[s].__ytmodShifted = false;
            }
            return;
        }
        if (lastShortsPrefState === curShorts && now - lastSidebarCollapseAt < 2000) return;
        lastShortsPrefState = curShorts;
        lastSidebarCollapseAt = now;
        try {
            var els = document.querySelectorAll('ytlr-guide-entry-renderer[aria-label*="Shorts" i], ytlr-pivot-bar-item-renderer[aria-label*="Shorts" i], [aria-label="Shorts"], [aria-label="shorts"]');
            for (var i = 0; i < els.length; i++) {
                var el = els[i];
                if (!el.classList.contains('ytmod-shorts-collapsed')) {
                    el.classList.add('ytmod-shorts-collapsed');
                }
                // Jika parent hanya membungkus item Shorts ini, ikut sembunyikan agar tidak menyisakan ruang kosong
                var p = el.parentElement;
                if (p && p.children && p.children.length === 1 && p.tagName !== 'BODY' && p.tagName !== 'YTLR-GUIDE-SECTION-RENDERER') {
                    if (!p.classList.contains('ytmod-shorts-collapsed')) {
                        p.classList.add('ytmod-shorts-collapsed');
                    }
                }
                // Rapikan offset vertikal (margin-top / transform translateY) bila sidebar memakai posisi absolut
                var target = (p && p.children && p.children.length === 1) ? p : el;
                var listParent = target.parentElement;
                if (listParent && listParent.children && listParent.children.length > 2) {
                    var step = 0;
                    var prevTop = null;
                    var passed = false;
                    for (var c = 0; c < listParent.children.length; c++) {
                        var ch = listParent.children[c];
                        if (ch === target) { passed = true; continue; }
                        var cs = window.getComputedStyle ? window.getComputedStyle(ch) : null;
                        if (cs && (cs.position === 'absolute' || (cs.transform && cs.transform !== 'none'))) {
                            var rect = ch.getBoundingClientRect();
                            if (!passed) {
                                if (prevTop !== null && rect.top > prevTop) step = rect.top - prevTop;
                                prevTop = rect.top;
                            } else if (step > 0 && !ch.__ytmodShifted) {
                                ch.__ytmodShifted = true;
                                ch.classList.add('ytmod-shorts-shifted');
                                ch.style.marginTop = '-' + Math.round(step) + 'px';
                            }
                        }
                    }
                }
            }
        } catch (_) {}
    }

    function shortsTick() {
        if (menuOpen()) return;
        collapseShortsSidebarGap();
        var v = activePlayingVideo();
        if (!isActiveShortsContext(v)) {
            hideBrowseAdTiles();
            return;
        }
        var now = Date.now();
        if (adBlockEnabled() && now - lastShortsAdSkipAt > 1200) {
            var player = playerEl();
            var adClass = !!(player && player.classList && player.classList.contains('ad-showing'));
            if (adClass || hasVisibleSponsoredBadge()) {
                lastShortsAdSkipAt = now;
                dispatchKey(KEY_DOWN, 'ArrowDown', 'ArrowDown');
                toast(t('shortsAdSkipped'));
            }
        }
    }
    __ytmodEvery('shorts', shortsTick, 800);

    /* ---------- remote shortcuts ---------- */

    var lastKeyCode = 0;
    var lastKeyAt = 0;
    var greenHoldStart = 0;
    var greenMenuOpened = false;
    function once(code) {
        var now = Date.now();
        if (code === lastKeyCode && now - lastKeyAt < 300) return false;
        lastKeyCode = code;
        lastKeyAt = now;
        return true;
    }

    window.addEventListener('keyup', function (evt) {
        if (evt.keyCode === KEY_GREEN && !menuOpen()) {
            greenHoldStart = 0;
            greenMenuOpened = false;
        }
    }, true);

    window.addEventListener('keydown', function (evt) {
        if (evt.keyCode === KEY_GREEN && !menuOpen()) {
            // Hold Green for a second as an alternative way to open the menu,
            // for remotes that never deliver the Yellow key.
            if (greenHoldStart && !greenMenuOpened && Date.now() - greenHoldStart > 800) {
                greenMenuOpened = true;
                openMenu();
                consume(evt);
                return;
            }
            if (!once(KEY_GREEN)) return;
            greenHoldStart = Date.now();
            greenMenuOpened = false;
            var on = !sbEnabled();
            setSbEnabled(on);
            refreshSb();
            toast(on ? t('toastSbOn') : t('toastSbOff'));
        } else if (!menuOpen() && audioOnlyEnabled() && (evt.keyCode === KEY_ZERO || evt.keyCode === KEY_ENTER || evt.keyCode === KEY_BACK || evt.keyCode === KEY_ESC)) {
            if (!once(evt.keyCode)) return;
            setAudioOnlyEnabled(false);
            evt.preventDefault();
            evt.stopPropagation();
            if (evt.stopImmediatePropagation) evt.stopImmediatePropagation();
        } else if (evt.keyCode === KEY_ZERO && !menuOpen()) {
            var zTag = (evt.target && evt.target.tagName) ? String(evt.target.tagName).toUpperCase() : '';
            if (zTag === 'INPUT' || zTag === 'TEXTAREA' || (evt.target && evt.target.isContentEditable)) return;
            if (!once(KEY_ZERO)) return;
            setAudioOnlyEnabled(!audioOnlyEnabled());
        } else if (evt.keyCode === KEY_ONE && !menuOpen()) {
            var tag = (evt.target && evt.target.tagName) ? String(evt.target.tagName).toUpperCase() : '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || (evt.target && evt.target.isContentEditable)) return;
            if (!once(KEY_ONE)) return;
            retryKaraoke();
            toast(t('toastLrcReload'));
        } else if (evt.keyCode === KEY_BLUE && !menuOpen()) {
            if (!once(KEY_BLUE)) return;
            toast(t('toastReload'));
            try { window.opener.postMessage({ action: 'reload' }, '*'); } catch (_) {}
        } else if (evt.keyCode === KEY_REWIND && !menuOpen()) {
            if (lastSkip && Date.now() - lastSkip.at < 8000) {
                var vidEl = document.querySelector('video');
                if (vidEl && isFinite(lastSkip.from)) {
                    vidEl.currentTime = lastSkip.from;
                    skipIgnoreUntil = Date.now() + 10000;
                    toast(t('toastSbUndo').replace('{cat}', catLabel(lastSkip.category)));
                    lastSkip = null;
                }
            }
        }
    }, true);

    /* ---------- test hooks (read-only / diagnostics) ---------- */

    window.__ytmod = {
        version: 3,
        sbEnabled: sbEnabled,
        categoryEnabled: categoryEnabled,
        clockEnabled: clockEnabled,
        menuOpen: menuOpen,
        openMenu: openMenu,
        closeMenu: closeMenu,
        speed: currentSpeed,
        karaoke: function () {
            return { enabled: karaokeEnabled(), state: karaokeState, lines: karaokeLines.length, index: karaokeIndex, attempts: karaokeAttempts };
        },
        mic: function () {
            return { enabled: micEnabled(), live: !!micStream, gain: micGainValue(), ctx: audioCtx ? audioCtx.state : '' };
        },
        vocal: function () {
            return { enabled: vocalEnabled(), source: !!videoSource, mode: vocalMode(), strength: vocalStrength(), error: vocalErrorMsg };
        },
        quality: currentQuality,
        subtitlesOn: subtitlesOn,
        autonavEnabled: autonavEnabled,
        sleepMinutes: sleepMinutes,
        lang: lang,
        thumbs: function () { return { quality: thumbQuality(), upgraded: thumbsUpgraded }; },
        segments: function () { return segments.slice(); },
        currentVideoId: function () { return currentVideoId; },
        isAdUrl: isAdUrl,
        adBlockEnabled: adBlockEnabled,
        dimLevel: dimLevel,
        lyricsSize: lyricsSize,
        vocalStrength: vocalStrength,
        micEchoEnabled: micEchoEnabled,
        buildLyricQueries: buildLyricQueries,
        isShortsPage: isShortsPage,
        shortsDiag: shortsDiagInfo,
        openShorts: openShortsTest,
        shortsEnabled: shortsEnabled
    };

    /* ---------- Exit, Jam digital & patch iklan inti ---------- */
    (function () {
        var CLOCK_ID = 'ytmod-clock';
        var EXIT = 10182;
        var RED = 403;

        // JSON.parse ad-stripping sudah digabung ke wrapper tunggal parseWrap di atas.

        try { tizen.tvinputdevice.registerKey('Exit'); } catch (_) {}
        try { tizen.tvinputdevice.registerKey('ColorF0Red'); } catch (_) {}

        function pad2(n) { return n < 10 ? '0' + n : String(n); }
        function renderClock() {
            var el = document.getElementById(CLOCK_ID);
            if (!clockEnabled()) {
                if (el) el.style.display = 'none';
                return;
            }
            if (!el) {
                el = document.createElement('div');
                el.id = CLOCK_ID;
                el.style.cssText = 'position:fixed;top:18px;right:24px;z-index:2147483647;padding:4px 8px;border-radius:4px;background:rgba(0,0,0,0.45);color:#fff;font-family:Arial,sans-serif;font-size:18px;font-weight:bold;line-height:1;pointer-events:none;letter-spacing:0.5px;';
                (document.body || document.documentElement).appendChild(el);
            }
            el.style.display = 'block';
            var d = new Date();
            var tStr = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
            if (el.textContent !== tStr) el.textContent = tStr;
        }
        syncClockFn = renderClock;
        renderClock();
        __ytmodEvery('clock', renderClock, 15000);

        var lastK = 0;
        var lastT = 0;
        window.addEventListener('keydown', function (evt) {
            if (evt.keyCode === EXIT) {
                var now = Date.now();
                if (lastK === EXIT && now - lastT < 300) return;
                lastK = EXIT; lastT = now;
                try { window.opener.postMessage({ action: 'exit' }, '*'); } catch (_) {}
                return;
            }
            if (evt.keyCode === RED) {
                var now2 = Date.now();
                if (lastK === RED && now2 - lastT < 300) return;
                lastK = RED; lastT = now2;
                var on = !clockEnabled();
                setClockEnabled(on);
                toast(on ? t('toastClockOn') : t('toastClockOff'));
            }
        }, true);
    })();


    try { if (window.tizen && window.tizen.tvinputdevice) window.tizen.tvinputdevice.registerKey('1'); } catch (_) { __ytmodLog('key:reg1', _); }
})();
