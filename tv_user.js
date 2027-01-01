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
    try { window.__ytmodAlive = true; } catch (_) {}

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
    var KEY_RED = 403;
    var KEY_PAGE_UP = 33;
    var KEY_PAGE_DOWN = 34;

    // Tizen names the colour keys ColorF0Red / ColorF1Green / ColorF2Yellow /
    // ColorF3Blue. Registering the wrong name fails silently, so try each one
    // independently and keep going if a firmware does not know a key.
    var COLOR_KEYS = ['ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue', 'MediaRewind', 'ChannelUp', 'ChannelDown', '0', '1'];
    for (var ck = 0; ck < COLOR_KEYS.length; ck++) {
        try { tizen.tvinputdevice.registerKey(COLOR_KEYS[ck]); } catch (_) {}
    }

    /* localStorage on a Tizen TV goes through the file layer, so a read is a
     * synchronous IPC-ish hit. Several 250/800/2500 ms ticks read the same few
     * keys every pass (categories alone are read once per segment per tick),
     * so storageGet memoises. storageSet is the only writer, and the one place
     * that bypasses it (resetSettings) calls resetStorageCache(), so the map
     * cannot go stale. */
    var _kvCache = {};
    function storageGet(k) {
        if (Object.prototype.hasOwnProperty.call(_kvCache, k)) return _kvCache[k];
        var v;
        try { v = localStorage.getItem(k); } catch (_) { v = null; }
        _kvCache[k] = v;
        return v;
    }
    function storageSet(k, v) {
        v = String(v);
        _kvCache[k] = v;
        try { localStorage.setItem(k, v); } catch (_) {}
    }
    function resetStorageCache() { _kvCache = {}; }

    function adBlockEnabled() { return storageGet(ADBLOCK_KEY) !== '0'; }
    function setAdBlockEnabled(v) { storageSet(ADBLOCK_KEY, v ? '1' : '0'); }
    function shortsEnabled() { return storageGet(SHORTS_KEY) !== '0'; }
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
            '[data-browse-id="FEshorts"],[pivot-identifier="FEshorts"],[guide-entry-id="FEshorts"],' +
            'ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts]{' +
            'display:none !important;visibility:hidden !important;pointer-events:none !important;height:0 !important;min-height:0 !important;max-height:0 !important;margin:0 !important;padding:0 !important;overflow:hidden !important;}' +
            '.ytmod-shorts-collapsed{display:none !important;visibility:hidden !important;pointer-events:none !important;height:0 !important;min-height:0 !important;max-height:0 !important;margin:0 !important;padding:0 !important;overflow:hidden !important;}';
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
    function sbEnabled() { return storageGet(SB_KEY) !== '0'; }
    function setSbEnabled(v) { storageSet(SB_KEY, v ? '1' : '0'); }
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
            '.ytmod-ch-hidden{display:none !important;visibility:hidden !important;pointer-events:none !important;width:0 !important;height:0 !important;min-width:0 !important;min-height:0 !important;margin:0 !important;padding:0 !important;overflow:hidden !important;}' +
            'ytlr-ad-slot-renderer,ytlr-ad-renderer,ytlr-in-feed-ad-layout-renderer,ytlr-promoted-sparkles-web-renderer,[data-type="ad"]{display:none !important;}' +
            '.clJQEe{background-color:rgba(255,255,255,.1) !important;}' +
            '.app-quality-root .V7jTHe,.app-quality-root .g6XRz,.app-quality-root ytlr-progress-bar span{background-color:transparent !important;}' +
            '.app-quality-root .h51Ydb .QFqCxd::before,.app-quality-root ytlr-video-metadata-line span::before{background-color:transparent !important;}' +
            '.app-quality-root .UMztjd.CgA6bd:not(.lu66D):not(.A3hNWd):not(.uSQz4c){background-color:transparent !important;}' +
            '.app-quality-root .k0HoAc yt-formatted-string{text-shadow:0 1px 3px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.7) !important;}' +
            '#ytmod-tv-menu,#ytmod-tv-menu *{box-sizing:border-box;}' +
            '#ytmod-tv-menu{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483646;' +
            'display:none;align-items:center;justify-content:flex-end;padding:20px 28px;background:rgba(0,0,0,.14);' +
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
            '.m-clock-big{display:none}#ytmod-tv-menu .m-shell.is-home .m-clock-big{display:block;padding:14px 22px;font-size:54px;font-weight:700;color:#fff}#ytmod-tv-menu .m-shell.is-home .m-main{display:none}#ytmod-tv-menu .m-shell.is-app .m-tabs{display:none}#ytmod-tv-menu .m-shell.is-app .m-crumb{display:flex}#ytmod-tv-menu .m-shell.is-home .m-bottom{flex:1;display:flex;flex-direction:column;justify-content:space-between;border:0;background:none}#ytmod-tv-menu .m-shell.is-home .m-tabs{flex-wrap:wrap;justify-content:flex-start}#ytmod-tv-menu .m-shell.is-home .mtab{flex:0 0 33.33%;box-sizing:border-box;font-size:13px;color:#fff;padding:14px 4px 12px}#ytmod-tv-menu .m-shell.is-home .mtab-ico{width:66px;height:66px;display:flex;align-items:center;justify-content:center;border-radius:19px;margin-bottom:8px;color:#fff;background:#334155;border:2.5px solid transparent;box-shadow:0 6px 16px rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.22)}#ytmod-tv-menu .m-shell.is-home .mtab-ico svg{width:32px;height:32px;display:block}#ytmod-tv-menu .m-shell.is-app .m-crumb svg{width:24px;height:24px;display:inline-block;vertical-align:middle;margin-right:8px;color:#fff}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(1) .mtab-ico{background:linear-gradient(135deg,#ef4444,#b91c1c)}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(2) .mtab-ico{background:linear-gradient(135deg,#3b82f6,#1d4ed8)}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(3) .mtab-ico{background:linear-gradient(135deg,#a855f7,#7e22ce)}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(4) .mtab-ico{background:linear-gradient(135deg,#14b8a6,#0f766e)}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(5) .mtab-ico{background:linear-gradient(135deg,#06b6d4,#4f46e5)}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(6) .mtab-ico{background:linear-gradient(135deg,#ec4899,#be185d)}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(7) .mtab-ico{background:linear-gradient(135deg,#64748b,#334155)}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(8) .mtab-ico{background:linear-gradient(135deg,#f59e0b,#c2410c)}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(9) .mtab-ico{background:linear-gradient(135deg,#0ea5e9,#0369a1)}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(10) .mtab-ico{background:linear-gradient(135deg,#f43f5e,#be123c)}#ytmod-tv-menu .m-shell.is-home .mtab:nth-child(11) .mtab-ico{background:linear-gradient(135deg,#dc2626,#7f1d1d)}#ytmod-tv-menu .m-shell.is-home .mtab.focus .mtab-ico{border-color:#fff;box-shadow:0 8px 20px rgba(0,0,0,.45),0 0 0 3px rgba(255,255,255,.22)}' +
            '@-webkit-keyframes ytmodMarquee{0%{-webkit-transform:translateX(156px);transform:translateX(156px);}100%{-webkit-transform:translateX(-100%);transform:translateX(-100%);}}@keyframes ytmodMarquee{0%{-webkit-transform:translateX(156px);transform:translateX(156px);}100%{-webkit-transform:translateX(-100%);transform:translateX(-100%);}}#ytmod-tv-menu#ytmod-tv-menu .m-shell{width:460px!important;min-width:460px!important;max-width:460px!important;height:auto!important;max-height:86vh!important;box-sizing:border-box;background:rgba(17,24,39,.90);-webkit-backdrop-filter:none;backdrop-filter:none;border:10px solid #000!important;border-radius:42px!important;overflow:hidden}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home{height:76vh!important;max-height:86vh!important;}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-app{height:76vh!important;max-height:86vh!important;}#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-notch{flex:none;width:156px;height:28px;border-radius:14px;background:#000;margin:10px auto 0;overflow:hidden;position:relative;display:flex;align-items:center;border:1px solid rgba(255,255,255,.10)}#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-notch-txt{display:inline-block;white-space:nowrap;font-size:12px;font-weight:600;letter-spacing:0.4px;color:#fff;padding-right:18px;-webkit-animation:ytmodMarquee 5.8s linear infinite;animation:ytmodMarquee 5.8s linear infinite}#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-speed{display:none!important}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home .m-head{display:none}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home .m-clock-big{display:flex;justify-content:space-between;align-items:center;font-size:14px;font-weight:400;padding:14px 24px 8px}#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-time{font-size:20px;white-space:nowrap;font-weight:700;color:#fff}#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-active{color:#e2e8f0}#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-x{width:42px;height:42px;line-height:42px;text-align:center;border-radius:21px;background:rgba(31,41,55,.72);color:#fff;font-size:18px;cursor:pointer}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home .m-bottom{order:3;flex:none;justify-content:flex-end}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home .m-hint{font-size:9px}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home .m-speed{display:none!important}#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-speed-row{display:flex;justify-content:space-between;margin-bottom:12px}#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-speed-bar{height:6px;border-radius:3px;background:#475569}#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-speed-fill{height:6px;border-radius:3px;background:#60a5fa}' +
            '#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home .m-bottom{order:1;flex:1;display:flex;flex-direction:column;justify-content:flex-start;padding:18px 20px 10px}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home .m-speed{display:none!important}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home .m-hint{display:none}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home .m-gesture{display:none}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-home::after{content:"";order:4;flex:none;margin:auto auto 12px;width:140px;height:5px;border-radius:3px;background:rgba(255,255,255,.85)}#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-credit{display:none!important}' +
            '#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-app .m-head{display:none}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-app .m-crumb{background:none;border:0;padding:8px 4px;font-size:24px;font-weight:700}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-app .m-crumb-arr{font-size:30px;margin-right:14px}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-app .mcard.info{margin:0;border:0;border-radius:0;background:rgba(31,41,55,.82);padding-top:8px;padding-bottom:8px}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-app .mcard:not(.info)+.mcard.info{margin-top:10px;border-radius:20px 20px 0 0;padding-top:16px}#ytmod-tv-menu#ytmod-tv-menu .m-shell.is-app .mcard.info:last-child{border-radius:0 0 20px 20px;padding-bottom:16px}' +
            '#ytmod-tv-menu#ytmod-tv-menu .m-shell .m-bottom{background:none}#ytmod-tv-menu .mtitle,#ytmod-tv-menu .msub,#ytmod-tv-menu .m-time,#ytmod-tv-menu .m-active,#ytmod-tv-menu .mtab-txt{text-shadow:0 1px 3px rgba(0,0,0,.65)}' +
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
        if (idx < 0) idx = VOCAL_STRENGTHS.length - 1;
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

    /* fetch().json() is parsed by the engine, not by the global JSON.parse,
     * so parseWrap never sees those bodies. Instead of re-serialising them
     * (stringify+parse costs a full copy on a low-end TV), hand the already
     * parsed object straight to the cleaners below. Both are hoisted, and the
     * wrapper defers to them at call time, so installing this before the
     * cleaners are defined is safe. */
    var __ytmodCleanFns = [];
    function registerCleaner(fn) { __ytmodCleanFns.push(fn); }
    if (typeof Response !== 'undefined' && Response.prototype && typeof Response.prototype.json === 'function' && !Response.prototype.__ytmodJsonPatched) {
        var origJson = Response.prototype.json;
        var jsonWrap = function () {
            return origJson.apply(this, arguments).then(function (body) {
                if (!body || typeof body !== 'object') return body;
                for (var i = 0; i < __ytmodCleanFns.length; i++) {
                    try { __ytmodCleanFns[i](body); } catch (_) {}
                }
                return body;
            });
        };
        Response.prototype.__ytmodJsonPatched = true;
        Response.prototype.json = jsonWrap;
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
            playerCallReset();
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
    var VOCAL_STRENGTHS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
    var VOCAL_MODES = ['balanced', 'aggressive', 'total'];
    var vocalErrorMsg = '';
    var vocalErrorEl = null;
    var audioCtx = null;
    var VOL_BOOST_KEY = 'ytmod_vol_boost';
    var VOL_BOOST_STEPS = [100, 125, 150, 200];
    var volBoostGain = null;
    var volBoostComp = null;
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
        return isFinite(v) && v >= 0.1 && v <= 1 ? Math.round(v * 10) / 10 : 1.0;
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
            if ((vocalEnabled() || volBoostValue() > 100) && vocalErrorEl !== v) {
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
                if ((vocalEnabled() || volBoostValue() > 100) && vocalErrorEl !== v) {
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
        disconnectDspNodes();
        var chainTail = outAnalyser;
        if (dspActive()) {
            var bands = [
                { freq: 60, type: 'lowshelf', gain: eqBandValue('60') },
                { freq: 250, type: 'peaking', gain: eqBandValue('250'), q: 1.0 },
                { freq: 1000, type: 'peaking', gain: eqBandValue('1k'), q: 1.0 },
                { freq: 4000, type: 'peaking', gain: eqBandValue('4k'), q: 1.0 },
                { freq: 12000, type: 'highshelf', gain: eqBandValue('12k') }
            ];
            for (var bi = 0; bi < bands.length; bi++) {
                var bf = ctx.createBiquadFilter();
                bf.type = bands[bi].type;
                bf.frequency.value = bands[bi].freq;
                if (bands[bi].q) bf.Q.value = bands[bi].q;
                bf.gain.value = bands[bi].gain;
                chainTail.connect(bf);
                chainTail = bf;
                dspNodes.push(bf);
            }
            var bass = bassBoostValue();
            if (bass > 0) {
                var bassF = ctx.createBiquadFilter();
                bassF.type = 'lowshelf';
                bassF.frequency.value = 85;
                bassF.gain.value = bass;
                chainTail.connect(bassF);
                chainTail = bassF;
                dspNodes.push(bassF);
            }
            if (dialogBoostEnabled()) {
                var dlgHp = ctx.createBiquadFilter();
                dlgHp.type = 'highpass';
                dlgHp.frequency.value = 110;
                dlgHp.Q.value = 0.707;
                var dlgPk = ctx.createBiquadFilter();
                dlgPk.type = 'peaking';
                dlgPk.frequency.value = 2800;
                dlgPk.Q.value = 1.1;
                dlgPk.gain.value = 5;
                chainTail.connect(dlgHp);
                dlgHp.connect(dlgPk);
                chainTail = dlgPk;
                dspNodes.push(dlgHp, dlgPk);
            }
            var cm = compMode();
            if (cm !== 'off' && typeof ctx.createDynamicsCompressor === 'function') {
                var comp = ctx.createDynamicsCompressor();
                if (cm === 'night') {
                    comp.threshold.value = -26;
                    comp.knee.value = 18;
                    comp.ratio.value = 10;
                    comp.attack.value = 0.006;
                    comp.release.value = 0.18;
                } else {
                    comp.threshold.value = -16;
                    comp.knee.value = 14;
                    comp.ratio.value = 4;
                    comp.attack.value = 0.01;
                    comp.release.value = 0.2;
                }
                chainTail.connect(comp);
                chainTail = comp;
                dspNodes.push(comp);
            }
        }
        if (volBoostGain) { try { volBoostGain.disconnect(); } catch (_) {} }
        if (volBoostComp) { try { volBoostComp.disconnect(); } catch (_) {} }
        var vb = volBoostValue();
        if (vb > 100) {
            if (!volBoostGain) volBoostGain = ctx.createGain();
            volBoostGain.gain.value = vb / 100;
            chainTail.connect(volBoostGain);
            if (typeof ctx.createDynamicsCompressor === 'function') {
                if (!volBoostComp) {
                    volBoostComp = ctx.createDynamicsCompressor();
                    volBoostComp.threshold.value = -4;
                    volBoostComp.knee.value = 12;
                    volBoostComp.ratio.value = 6;
                    volBoostComp.attack.value = 0.004;
                    volBoostComp.release.value = 0.12;
                }
                volBoostGain.connect(volBoostComp);
                volBoostComp.connect(ctx.destination);
            } else {
                volBoostGain.connect(ctx.destination);
            }
        } else {
            chainTail.connect(ctx.destination);
        }
    }
    var DSP_PRESET_KEY = 'ytmod_dsp_preset';
    var DSP_PRESETS = ['off', 'music', 'movie', 'dialog', 'night', 'custom'];
    var DSP_PRESET_MAP = {
        off:    { '60': 0,  '250': 0,  '1k': 0, '4k': 0, '12k': 0, bass: 0, dialog: false, comp: 'off' },
        music:  { '60': 4,  '250': 1,  '1k': -1,'4k': 2, '12k': 4, bass: 3, dialog: false, comp: 'soft' },
        movie:  { '60': 5,  '250': 1,  '1k': 0, '4k': 3, '12k': 2, bass: 6, dialog: true,  comp: 'soft' },
        dialog: { '60': -3, '250': -1, '1k': 3, '4k': 5, '12k': 1, bass: 0, dialog: true,  comp: 'soft' },
        night:  { '60': -4, '250': 0,  '1k': 2, '4k': 3, '12k': -1,bass: 0, dialog: true,  comp: 'night' }
    };
    var EQ_KEYS = { '60': 'ytmod_eq_60', '250': 'ytmod_eq_250', '1k': 'ytmod_eq_1k', '4k': 'ytmod_eq_4k', '12k': 'ytmod_eq_12k' };
    var BASS_KEY = 'ytmod_bass_boost';
    var BASS_STEPS = [0, 3, 6, 9];
    var DIALOG_KEY = 'ytmod_dialog_boost';
    var COMP_KEY = 'ytmod_comp_mode';
    var COMP_MODES = ['off', 'soft', 'night'];
    var dspNodes = [];
    function disconnectDspNodes() {
        for (var i = 0; i < dspNodes.length; i++) {
            try { dspNodes[i].disconnect(); } catch (_) {}
        }
        dspNodes = [];
    }
    function dspPreset() {
        var p = storageGet(DSP_PRESET_KEY);
        return DSP_PRESETS.indexOf(p) >= 0 ? p : 'off';
    }
    function dspPresetLabel() {
        var p = dspPreset();
        if (p === 'music') return t('dspMusic');
        if (p === 'movie') return t('dspMovie');
        if (p === 'dialog') return t('dspDialog');
        if (p === 'night') return t('dspNight');
        if (p === 'custom') return t('dspCustom');
        return t('off');
    }
    function eqBandValue(band) {
        var n = parseInt(storageGet(EQ_KEYS[band]), 10);
        return isFinite(n) ? Math.max(-9, Math.min(9, n)) : 0;
    }
    function eqBandLabel(band) {
        var v = eqBandValue(band);
        return (v > 0 ? '+' : '') + v + ' dB';
    }
    function adjustEqBand(band, dir) {
        var next = eqBandValue(band) + (dir < 0 ? -1 : 1);
        if (next < -9) next = -9;
        if (next > 9) next = 9;
        storageSet(EQ_KEYS[band], String(next));
        storageSet(DSP_PRESET_KEY, 'custom');
        applyVocal();
    }
    function bassBoostValue() {
        var n = parseInt(storageGet(BASS_KEY), 10);
        return BASS_STEPS.indexOf(n) >= 0 ? n : 0;
    }
    function bassBoostLabel() {
        var b = bassBoostValue();
        return b > 0 ? ('+' + b + ' dB') : t('off');
    }
    function cycleBassBoost(dir) {
        var idx = BASS_STEPS.indexOf(bassBoostValue());
        if (idx < 0) idx = 0;
        var step = dir < 0 ? -1 : 1;
        storageSet(BASS_KEY, String(BASS_STEPS[(idx + step + BASS_STEPS.length) % BASS_STEPS.length]));
        storageSet(DSP_PRESET_KEY, 'custom');
        applyVocal();
    }
    function dialogBoostEnabled() { return storageGet(DIALOG_KEY) === '1'; }
    function setDialogBoost(on) {
        storageSet(DIALOG_KEY, on ? '1' : '0');
        storageSet(DSP_PRESET_KEY, 'custom');
        applyVocal();
    }
    function compMode() {
        var m = storageGet(COMP_KEY);
        return COMP_MODES.indexOf(m) >= 0 ? m : 'off';
    }
    function compModeLabel() {
        var m = compMode();
        if (m === 'night') return t('compNight');
        if (m === 'soft') return t('compSoft');
        return t('off');
    }
    function cycleCompMode(dir) {
        var idx = COMP_MODES.indexOf(compMode());
        if (idx < 0) idx = 0;
        var step = dir < 0 ? -1 : 1;
        storageSet(COMP_KEY, COMP_MODES[(idx + step + COMP_MODES.length) % COMP_MODES.length]);
        storageSet(DSP_PRESET_KEY, 'custom');
        applyVocal();
    }
    function applyDspPreset(preset) {
        storageSet(DSP_PRESET_KEY, preset);
        var cfg = DSP_PRESET_MAP[preset];
        if (cfg) {
            storageSet(EQ_KEYS['60'], String(cfg['60']));
            storageSet(EQ_KEYS['250'], String(cfg['250']));
            storageSet(EQ_KEYS['1k'], String(cfg['1k']));
            storageSet(EQ_KEYS['4k'], String(cfg['4k']));
            storageSet(EQ_KEYS['12k'], String(cfg['12k']));
            storageSet(BASS_KEY, String(cfg.bass));
            storageSet(DIALOG_KEY, cfg.dialog ? '1' : '0');
            storageSet(COMP_KEY, cfg.comp);
        }
        applyVocal();
    }
    function cycleDspPreset(dir) {
        var cur = dspPreset();
        var list = ['off', 'music', 'movie', 'dialog', 'night'];
        var idx = list.indexOf(cur);
        if (idx < 0) idx = 0;
        var step = dir < 0 ? -1 : 1;
        applyDspPreset(list[(idx + step + list.length) % list.length]);
    }
    function dspActive() {
        if (eqBandValue('60') !== 0 || eqBandValue('250') !== 0 || eqBandValue('1k') !== 0 || eqBandValue('4k') !== 0 || eqBandValue('12k') !== 0) return true;
        if (bassBoostValue() > 0 || dialogBoostEnabled() || compMode() !== 'off') return true;
        return false;
    }
    function volBoostValue() {
        var n = parseInt(storageGet(VOL_BOOST_KEY), 10);
        return VOL_BOOST_STEPS.indexOf(n) >= 0 ? n : 100;
    }
    function volBoostLabel() { return volBoostValue() + '%'; }
    function applyVolBoost() {
        var vb = volBoostValue();
        if (vb === 100 && !vocalEnabled() && !videoSourceEl) return;
        applyVocal();
    }
    function cycleVolBoost(dir) {
        var idx = VOL_BOOST_STEPS.indexOf(volBoostValue());
        if (idx < 0) idx = 0;
        var step = dir < 0 ? -1 : 1;
        storageSet(VOL_BOOST_KEY, String(VOL_BOOST_STEPS[(idx + step + VOL_BOOST_STEPS.length) % VOL_BOOST_STEPS.length]));
        applyVolBoost();
    }
    function setVocal(on) {
        storageSet(VOCAL_KEY, on ? '1' : '0');
        applyVocal();
    }
    __ytmodEvery('vocal', function () {
        if (vocalEnabled() || volBoostValue() > 100 || dspActive()) {
            var v = document.querySelector('video');
            if (v && v !== videoSourceEl) applyVocal();
            else if (audioCtx && audioCtx.state === 'suspended') {
                try { audioCtx.resume(); } catch (_) { __ytmodLog('vocal:resume', _); }
            }
        }
    }, 1000);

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
    var HIDE_ENDS_KEY = 'ytmod_hide_ends';
    var HIDE_COMMENTS_KEY = 'ytmod_hide_comments';
    var PILLARBOX_KEY = 'ytmod_pillarbox';
    var BUFFER_BOOST_KEY = 'ytmod_buffer_boost';
    var REMOTE_SEEK_KEY = 'ytmod_remote_seek';
    var REMOTE_SEEK_STEPS = [10, 30, 60];
    var SLEEP_UNTIL_KEY = 'ytmod_sleep_until';
    var QUALITIES = ['auto', 'hd2160', 'hd1440', 'hd1080', 'hd720'];
    var QUALITY_RANK = { hd2160: 5, hd1440: 4, hd1080: 3, hd720: 2, large: 1, medium: 0, small: -1, tiny: -2 };
    var UA_MODE_KEY = 'ytmod_ua_mode';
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
        },

        vi: {
            sponsor: 'Tài trợ',
            selfpromo: 'Tự quảng cáo',
            interaction: 'Kêu gọi tương tác',
            intro: 'Mở đầu',
            outro: 'Kết thúc',
            preview: 'Xem trước / tóm tắt',
            music_offtopic: 'Ngoài chủ đề âm nhạc',
            filler: 'Lan man',
        },
        th: {
            sponsor: 'ผู้สนับสนุน',
            selfpromo: 'โปรโมทตัวเอง',
            interaction: 'ขอให้มีส่วนร่วม',
            intro: 'ช่วงเริ่ม',
            outro: 'ช่วงท้าย',
            preview: 'ตัวอย่าง / สรุป',
            music_offtopic: 'นอกเรื่องดนตรี',
            filler: 'ช่วงคุยเล่น',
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
            tabShorts: 'Tab Sidebar',
            tabSystem: 'Sistem',
            tabRecycle: 'Recycle Bin',
            tabAudio: 'Audio DSP',
            tabBug: 'Bug Report & Saran',
            tabAbout: 'Tentang',
            dspPreset: 'Preset Soundbar',
            dspPresetSub: 'Pilih profil suara Musik / Film / Dialog / Malam',
            dspMusic: 'Musik',
            dspMovie: 'Film',
            dspDialog: 'Dialog',
            dspNight: 'Malam',
            dspCustom: 'Kustom',
            eq60: 'EQ 60 Hz (Sub-Bass)',
            eq60Sub: 'Tendangan bass rendah (-9 s/d +9 dB)',
            eq250: 'EQ 250 Hz (Warmth)',
            eq250Sub: 'Kehangatan & body suara (-9 s/d +9 dB)',
            eq1k: 'EQ 1 kHz (Mid/Vokal)',
            eq1kSub: 'Rentang tengah & vokal (-9 s/d +9 dB)',
            eq4k: 'EQ 4 kHz (Clarity)',
            eq4kSub: 'Kejelasan dialog & instrumen (-9 s/d +9 dB)',
            eq12k: 'EQ 12 kHz (Treble)',
            eq12kSub: 'Detail tinggi & udara (-9 s/d +9 dB)',
            bassBoost: 'Bass Boost',
            bassBoostSub: 'Penguat bass rendah ekstra (0 / +3 / +6 / +9 dB)',
            dialogBoost: 'Mode Dialog Bioskop',
            dialogBoostSub: 'Perjelas ucapan aktor & kurangi gemuruh',
            compMode: 'Kompresor Real-Time',
            compModeSub: 'Ratakan suara terlalu keras & bisikan pelan',
            compSoft: 'Film (Soft)',
            compNight: 'Malam (Kuat)',
            dspReset: 'Reset EQ & DSP',
            dspResetSub: 'Kembalikan seluruh EQ ke 0 dB (Flat)',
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
            audioOnlyHint: 'Audio Only • Tekan 0 / OK / Kembali untuk nyalakan layar',
            miniProg: 'Mini progress bar + SponsorBlock',
            miniProgSub: 'Garis tipis 2px di bawah layar dengan penanda segmen',
            cleanWatch: 'Mode Bioskop (Clean Watch)',
            cleanWatchSub: 'Sembunyikan overlay judul, kartu info & chat live',
            menuAccent: 'Warna aksen menu',
            menuTheme: 'Tema warna menu',
            menuThemeSub: 'Pilih suasana warna latar panel mod',
            themeMidnight: 'Midnight',
            themeOcean: 'Ocean',
            themePurple: 'Purple',
            themeCrimson: 'Crimson',
            themeEmerald: 'Emerald',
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
            liteAnim: 'Animasi ringan (Mode performa)',
            liteAnimSub: 'Matikan transition, animasi & box-shadow berat',
            devInspect: 'Inspek elemen aktif (Debug)',
            devInspectSub: 'Tampilkan kotak hijau fokus DOM & jalur JSON',
            changelog: 'Changelog / Catatan rilis',
            changelogSub: 'Lihat perubahan terbaru di dalam aplikasi',
            uaMode: 'Identitas TV (User-Agent)',
            uaModeSub: 'Pilih Tizen Asli jika kualitas 4K/HDR terasa kurang tajam',
            uaCobalt: 'Cobalt',
            uaSamsung: 'Samsung Cobalt 25',
            uaCobalt27: 'Cobalt 27 (Exp)',
            uaNative: 'Tizen Asli',
            uaRestartHint: 'Tutup & buka ulang aplikasi agar perubahan UA berlaku',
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
            bugReport: 'Lapor Bug',
            bugReportSub: 'Kirim laporan via QR GitHub atau Telegram',
            coffee: 'Traktir Kopi',
            coffeeSub: 'Tampilkan QR dukungan Buy Me a Coffee',
            coffeeHint: 'Scan QR dengan ponsel • Tekan OK / Kembali untuk menutup',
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
            hint: 'Panah: pilih tab/opsi  •  OK: buka/ubah  •  Kembali: kembali',
            hintBack: 'OK: ubah  ·  Kembali: menu utama',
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
            toastSbSkip: 'Lewati {cat} ({sec} dtk) · Rewind: batal',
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
            toastVocalCors: 'Hapus vokal gagal pada video ini (CORS/stream)',
            bufferBoost: 'Buffer agresif',
            bufferBoostSub: 'Minta video memuat lebih banyak di awal (preload auto)',
            remoteSeek: 'Lompat jarak CH+/RED',
            remoteSeekSub: 'Tombol CH+/CH- atau RED melompat sejauh ini',
            volBoost: 'Penguat volume (Booster)',
            volBoostSub: 'Naikkan suara lembut via Web Audio (100% / 125% / 150% / 200%)',
            hideEnds: 'Sembunyikan end screen',
            hideEndsSub: 'Buang layar saran di akhir video',
            hideComments: 'Sembunyikan komentar',
            hideCommentsSub: 'Buang panel komentar dan entry point-nya',
            pillarbox: 'Pillarbox video',
            pillarboxSub: 'Paksa video tetap rasio asli dengan tepi hitam (tidak crop)',
        },
        en: {
            title: 'YouTube mod settings',
            titleMod: 'Mod Settings',
            activeFeatures: 'active features',
            tabBlock: 'Blocking',
            tabPlay: 'Playback',
            tabKaraoke: 'Karaoke',
            tabLook: 'Appearance',
            tabShorts: 'Sidebar Tabs',
            tabSystem: 'System',
            tabRecycle: 'Recycle Bin',
            tabAudio: 'Audio DSP',
            tabBug: 'Bug Report & Ideas',
            tabAbout: 'About',
            dspPreset: 'Soundbar Preset',
            dspPresetSub: 'Choose Music / Movie / Dialog / Night profile',
            dspMusic: 'Music',
            dspMovie: 'Movie',
            dspDialog: 'Dialog',
            dspNight: 'Night',
            dspCustom: 'Custom',
            eq60: 'EQ 60 Hz (Sub-Bass)',
            eq60Sub: 'Deep bass punch (-9 to +9 dB)',
            eq250: 'EQ 250 Hz (Warmth)',
            eq250Sub: 'Body & warmth (-9 to +9 dB)',
            eq1k: 'EQ 1 kHz (Mid/Vocal)',
            eq1kSub: 'Center vocal range (-9 to +9 dB)',
            eq4k: 'EQ 4 kHz (Clarity)',
            eq4kSub: 'Speech clarity & presence (-9 to +9 dB)',
            eq12k: 'EQ 12 kHz (Treble)',
            eq12kSub: 'High detail & air (-9 to +9 dB)',
            bassBoost: 'Bass Boost',
            bassBoostSub: 'Extra low-end punch (0 / +3 / +6 / +9 dB)',
            dialogBoost: 'Cinema Dialog Mode',
            dialogBoostSub: 'Boost speech clarity & tame low rumble',
            compMode: 'Real-Time Compressor',
            compModeSub: 'Balance loud peaks & quiet whispers',
            compSoft: 'Movie (Soft)',
            compNight: 'Night (Strong)',
            dspReset: 'Reset EQ & DSP',
            dspResetSub: 'Set all EQ bands back to 0 dB (Flat)',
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
            audioOnlyHint: 'Audio Only • Press 0 / OK / Back to wake screen',
            miniProg: 'Mini progress bar + SponsorBlock',
            miniProgSub: 'Thin 2px bottom bar with segment markers',
            cleanWatch: 'Cinema Mode (Clean Watch)',
            cleanWatchSub: 'Hide title overlay, info cards & live chat',
            menuAccent: 'Menu accent color',
            menuTheme: 'Menu theme',
            menuThemeSub: 'Choose the mod panel background color theme',
            themeMidnight: 'Midnight',
            themeOcean: 'Ocean',
            themePurple: 'Purple',
            themeCrimson: 'Crimson',
            themeEmerald: 'Emerald',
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
            liteAnim: 'Lighter animations (Performance)',
            liteAnimSub: 'Disable heavy transitions, animations & shadows',
            devInspect: 'Inspect active element (Debug)',
            devInspectSub: 'Show mini green overlay of DOM focus & JSON keys',
            changelog: 'Changelog / Release notes',
            changelogSub: 'View recent changes inside the app',
            uaMode: 'TV Identity (User-Agent)',
            uaModeSub: 'Switch to Native Tizen if 4K/HDR looks soft',
            uaCobalt: 'Cobalt',
            uaSamsung: 'Samsung Cobalt 25',
            uaCobalt27: 'Cobalt 27 (Exp)',
            uaNative: 'Native Tizen',
            uaRestartHint: 'Restart the app for the UA change to take effect',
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
            bugReport: 'Bug Report',
            bugReportSub: 'Send report via GitHub QR or Telegram',
            coffee: 'Buy Me a Coffee',
            coffeeSub: 'Show support QR code on screen',
            coffeeHint: 'Scan QR with phone • Press OK / Back to close',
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
            hint: 'Arrows: select tab/option  •  OK: open/change  •  Back: back',
            hintBack: 'OK: change  ·  Back: main menu',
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
            toastSbSkip: 'Skipped {cat} ({sec}s) · Rewind: undo',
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
            toastVocalCors: 'Vocal cut failed on this video (CORS/stream)',
            bufferBoost: 'Aggressive buffering',
            bufferBoostSub: 'Ask the player to preload further ahead (preload auto)',
            remoteSeek: 'Remote seek step (CH+/RED)',
            remoteSeekSub: 'CH+/CH- or RED seeks by this amount',
            volBoost: 'Volume booster',
            volBoostSub: 'Boost quiet videos with soft limiter (100% / 125% / 150% / 200%)',
            hideEnds: 'Hide end screens',
            hideEndsSub: 'Remove the suggestion overlay at the end of a video',
            hideComments: 'Hide comments',
            hideCommentsSub: 'Remove the comment panel and its entry point',
            pillarbox: 'Pillarbox video',
            pillarboxSub: 'Keep the original aspect ratio with black bars (no cropping)',
        },
        ms: {
            title: 'Tetapan YouTube Mod',
            titleMod: 'Tetapan Mod',
            activeFeatures: 'ciri aktif',
            tabBlock: 'Sekat',
            tabPlay: 'Main',
            tabKaraoke: 'Karaoke',
            tabLook: 'Paparan',
            tabShorts: 'Tab Bar Sisi',
            tabSystem: 'Sistem',
            tabRecycle: 'Recycle Bin',
            tabAudio: 'Audio DSP',
            tabBug: 'Bug Report & Saran',
            tabAbout: 'Tentang',
            dspPreset: 'Soundbar Preset',
            dspPresetSub: 'Choose Music / Movie / Dialog / Night profile',
            dspMusic: 'Music',
            dspMovie: 'Movie',
            dspDialog: 'Dialog',
            dspNight: 'Night',
            dspCustom: 'Custom',
            eq60: 'EQ 60 Hz (Sub-Bass)',
            eq60Sub: 'Deep bass punch (-9 to +9 dB)',
            eq250: 'EQ 250 Hz (Warmth)',
            eq250Sub: 'Body & warmth (-9 to +9 dB)',
            eq1k: 'EQ 1 kHz (Mid/Vocal)',
            eq1kSub: 'Center vocal range (-9 to +9 dB)',
            eq4k: 'EQ 4 kHz (Clarity)',
            eq4kSub: 'Speech clarity & presence (-9 to +9 dB)',
            eq12k: 'EQ 12 kHz (Treble)',
            eq12kSub: 'High detail & air (-9 to +9 dB)',
            bassBoost: 'Bass Boost',
            bassBoostSub: 'Extra low-end punch (0 / +3 / +6 / +9 dB)',
            dialogBoost: 'Cinema Dialog Mode',
            dialogBoostSub: 'Boost speech clarity & tame low rumble',
            compMode: 'Real-Time Compressor',
            compModeSub: 'Balance loud peaks & quiet whispers',
            compSoft: 'Movie (Soft)',
            compNight: 'Night (Strong)',
            dspReset: 'Reset EQ & DSP',
            dspResetSub: 'Set all EQ bands back to 0 dB (Flat)',
            menuTextSize: 'Saiz teks menu',
            menuTextSizeSub: 'Saiz tulisan dalam panel menu mod',
            menuTextSm: 'Kecil',
            menuTextMd: 'Sederhana',
            menuTextLg: 'Besar',
            menuBg: 'Ketelusan menu',
            menuBgSub: 'Tukar latar panel mod (Glass / Solid / Gelap Pekat)',
            menuBgGlass: 'Glass',
            menuBgSolid: 'Solid',
            menuBgOpaque: 'Gelap Pekat',
            fadeFx: 'Kesan pudar lembut',
            fadeFxSub: 'Peralihan lembut semasa menu dan toast muncul/hilang',
            hideShop: 'Sembunyikan beli-belah / produk',
            hideShopSub: 'Buang kad beli-belah & pautan produk dalam video',
            hideWatermark: 'Sembunyikan watermark saluran',
            hideWatermarkSub: 'Buang logo kecil / lencana langgan di penjuru video',
            hideSuper: 'Sembunyikan Super Thanks / Gift',
            hideSuperSub: 'Bersihkan butang derma & Super Chat di skrin main',
            audioOnly: 'Mod Audio Sahaja (Skrin Hitam)',
            audioOnlySub: 'Matikan paparan video semasa mendengar muzik (Kunci 0)',
            audioOnlyHint: 'Audio Only • Tekan 0 / OK / Kembali untuk hidupkan skrin',
            miniProg: 'Bar kemajuan mini + SponsorBlock',
            miniProgSub: 'Garis nipis 2px di bawah skrin dengan penanda segmen',
            cleanWatch: 'Mod Pawagam (Clean Watch)',
            cleanWatchSub: 'Sembunyikan overlay tajuk, kad maklumat & chat langsung',
            menuAccent: 'Warna aksen menu',
            menuTheme: 'Tema warna menu',
            menuThemeSub: 'Pilih suasana warna latar panel mod',
            themeMidnight: 'Midnight',
            themeOcean: 'Ocean',
            themePurple: 'Purple',
            themeCrimson: 'Crimson',
            themeEmerald: 'Emerald',
            menuAccentSub: 'Warna penunjuk tab aktif & suis togol',
            accentRed: 'Merah',
            accentWhite: 'Putih',
            accentBlue: 'Biru',
            accentGreen: 'Hijau',
            accentAmber: 'Amber',
            plainLrcSpeed: 'Kelajuan skrol lirik biasa',
            plainLrcSpeedSub: 'Untuk lirik LRCLIB tanpa cap masa',
            spdSlow: 'Perlahan',
            spdNormal: 'Normal',
            spdFast: 'Laju',
            perfMode: 'Mod prestasi',
            perfModeSub: 'Selang semakan untuk TV lama vs baru',
            liteAnim: 'Animasi ringan (Mod prestasi)',
            liteAnimSub: 'Matikan transition, animasi & bayang berat',
            devInspect: 'Periksa elemen aktif (Debug)',
            devInspectSub: 'Papar kotak hijau fokus DOM & laluan JSON',
            changelog: 'Changelog / Nota keluaran',
            changelogSub: 'Lihat perubahan terkini dalam aplikasi',
            uaMode: 'Identiti TV (User-Agent)',
            uaModeSub: 'Pilih Tizen Asal jika kualiti 4K/HDR kurang tajam',
            uaCobalt: 'Cobalt',
            uaSamsung: 'Samsung Cobalt 25',
            uaCobalt27: 'Cobalt 27 (Exp)',
            uaNative: 'Tizen Asal',
            uaRestartHint: 'Mulakan semula aplikasi untuk menggunakan UA baharu',
            perfEco: 'Jimat Kuasa',
            perfFast: 'Responsif',
            memClean: 'Mod penjimat memori',
            memCleanSub: 'Bersihkan nod DOM tersembunyi & cache secara berkala (Tizen 5.0+)',
            memCleanRun: 'Bersihkan memori sekarang',
            memCleanRunSub: 'Kosongkan cache imej & memori sementara',
            diagLog: 'Log Diagnostik',
            diagLogSub: 'Papar ralat scheduler/runtime terkini',
            diagLogEmpty: 'Tiada ralat direkodkan.',
            diagLogClear: 'Padam Log Diagnostik',
            diagLogClearSub: 'Kosongkan memori log ralat',
            diagLogCleared: 'Log diagnostik dikosongkan.',
            bugReport: 'Lapor Bug',
            bugReportSub: 'Hantar laporan melalui QR GitHub atau Telegram',
            coffee: 'Traktir Kopi',
            coffeeSub: 'Papar kod QR sokongan Buy Me a Coffee',
            coffeeHint: 'Imbas QR dengan telefon • Tekan OK / Kembali untuk tutup',
            coffeeErr: 'Gagal memuatkan QR. Semak sambungan internet TV.',
            memCleanedToast: 'Cache memori dibersihkan',
            checkUpdate: 'Semak versi terbaru',
            checkUpdateSub: 'Semak rilis terbaru di GitHub arifstia/youtube-mod-rust',
            updateChecking: 'Menyemak kemas kini...',
            updateAvail: 'Kemas kini tersedia: v{ver} (terpasang v{cur})',
            updateLatest: 'Sudah versi terbaru (v{cur})',
            updateFail: 'Gagal menyemak kemas kini',
            shortsShow: 'Tunjukkan Shorts',
            shortsShowSub: 'Muat semula aplikasi secara automatik apabila ditukar',
            shortsAdBlock: 'Sekat iklan Shorts',
            shortsAdBlockSub: 'Langkau automatik iklan Bersponsor dalam Shorts',
            shortsShownToast: 'Shorts aktif — memuat semula...',
            shortsHiddenToast: 'Shorts disembunyikan — memuat semula...',
            shortsAdSkipped: 'Iklan Shorts dilangkau',
            hint: 'Anak panah: pilih tab/pilihan  •  OK: buka/ubah  •  Kembali: kembali',
            hintBack: 'OK: ubah  ·  Kembali: menu utama',
            adBlock: 'Sekat iklan',
            adBlockSub: 'Langkau iklan video dan sepanduk',
            sponsor: 'Langkau segmen penaja',
            sbSub: 'Lompati promosi di dalam video',
            categories: 'Kategori',
            catSub: 'kategori aktif',
            segmentsNow: 'Segmen aktif',
            category: 'Kategori: ',
            back: 'Kembali',
            clock: 'Jam digital',
            clockSub: 'Jam di penjuru kanan atas',
            karaoke: 'Mod karaoke',
            karaokeSub: 'Papar lirik tersinkron',
            sync: 'Sinkron lirik',
            syncSub: 'Geser lirik karaoke (per video)',
            seconds: 'saat',
            mic: 'Mikrofon',
            micSub: 'Suara mikrofon ke pembesar suara TV',
            micVol: 'Volum mikrofon',
            micVolSub: 'Tahap suara mikrofon',
            micEcho: 'Gema mikrofon',
            micEchoSub: 'Tambah kesan gema halus pada mic',
            vocal: 'Buang vokal',
            vocalSub: 'Buang vokal tengah lagu',
            vocalStr: 'Kekuatan vokal',
            vocalStrSub: 'Tahap peredaman vokal tengah',
            vocalMode: 'Mod hapus vokal',
            vocalModeSub: 'Seimbang, Agresif, atau Total (L-R)',
            vocalModeBalanced: 'Seimbang',
            vocalModeAggressive: 'Agresif',
            vocalModeTotal: 'Total',
            lrcRetry: 'Muat semula lirik (1)',
            lrcRetrySub: 'Cari semula lirik video semasa · pintasan kekunci 1',
            lrcSize: 'Saiz lirik',
            lrcSizeSub: 'Saiz teks lirik karaoke',
            sizeSmall: 'Kecil',
            sizeMedium: 'Sederhana',
            sizeLarge: 'Besar',
            dim: 'Malapkan skrin',
            dimSub: 'Gelapkan video (selamat untuk OLED)',
            auto: 'Auto',
            quality: 'Kualiti video',
            qualitySub: 'Kunci resolusi strim',
            subtitles: 'Sari kata',
            subsSub: 'Teks sari kata video',
            subsUnavailable: 'Sari kata tidak tersedia untuk video ini',
            autoplay: 'Autoplay seterusnya',
            autoplaySub: 'Main video seterusnya secara automatik',
            speed: 'Kelajuan main',
            speedSub: 'Kelajuan main video',
            sleep: 'Pemasa tidur',
            sleepSub: 'Jeda automatik selepas tempoh tertentu',
            language: 'Bahasa',
            thumbQuality: 'Kualiti thumbnail',
            thumbQualitySub: 'Resolusi imej video',
            langSub: 'Bahasa menu tetapan',
            reset: 'Set semula tetapan',
            resetSub: 'Padam semua tetapan mod',
            resetConfirm: 'Tekan OK lagi dalam 5 saat untuk set semula semua tetapan',
            close: 'Tutup',
            closeSub: 'Tutup menu dan kembali ke video',
            openShorts: 'Buka Shorts (Uji)',
            openShortsSub: 'Navigasi terus ke #/shorts',
            shortsDiag: 'Info Diagnostik',
            shortsOpening: 'Membuka #/shorts...',
            shortsFailed: 'Gagal membuka #/shorts',
            on: 'HIDUP',
            off: 'MATI',
            segments: 'segmen',
            minutes: 'min',
            resetDone: 'Tetapan ditetapkan semula',
            sleepDone: 'Pemasa tidur: video dijeda',
            modSummary: 'Buka menu tetapan YouTube Mod',
            toastSbSegs: 'SponsorBlock: {n} segmen',
            toastSbSkip: 'Langkau {cat} ({sec} saat) · Rewind: batal',
            toastSbOn: 'SponsorBlock: HIDUP',
            toastSbOff: 'SponsorBlock: MATI',
            toastSbUndo: 'Batal langkau {cat}',
            toastReload: 'Memuat semula...',
            toastClockOn: 'Jam: HIDUP',
            toastClockOff: 'Jam: MATI',
            toastLrcReload: 'Memuat semula lirik...',
            toastLrcSearching: 'Mencari lirik...',
            toastLrcNotFound: 'Lirik tidak ditemui',
            toastLrcNoTitle: 'Tajuk video belum terbaca',
            toastLrcFail: 'Gagal memuatkan lirik',
            toastLrcRetry: ' (cuba semula...)',
            toastMicUnavail: 'Mikrofon tidak tersedia',
            toastMicFail: 'Mikrofon gagal: ',
            toastVocalNoCtx: 'Hapus vokal gagal: AudioContext tidak tersedia',
            toastVocalCors: 'Hapus vokal gagal pada video ini (CORS/strim)',
            bufferBoost: 'Buffer agresif',
            bufferBoostSub: 'Minta video memuatkan lebih banyak di awal (preload auto)',
            remoteSeek: 'Lompatan CH+/RED',
            remoteSeekSub: 'Butang CH+/CH- atau RED melompat sejauh ini',
            volBoost: 'Penguat suara (Booster)',
            volBoostSub: 'Naikkan suara perlahan melalui Web Audio (100% / 125% / 150% / 200%)',
            hideEnds: 'Sembunyikan end screen',
            hideEndsSub: 'Buang skrin cadangan di hujung video',
            hideComments: 'Sembunyikan komen',
            hideCommentsSub: 'Buang panel komen dan pintu masuknya',
            pillarbox: 'Pillarbox video',
            pillarboxSub: 'Paksa video kekal nisbah asal dengan tepi hitam (tiada crop)',
        },
        es: {
            title: 'Ajustes de YouTube Mod',
            titleMod: 'Ajustes del Mod',
            activeFeatures: 'funciones activas',
            tabBlock: 'Bloqueo',
            tabPlay: 'Reproducción',
            tabKaraoke: 'Karaoke',
            tabLook: 'Aspecto',
            tabShorts: 'Pestañas',
            tabSystem: 'Sistema',
            tabRecycle: 'Recycle Bin',
            tabAudio: 'Audio DSP',
            tabBug: 'Errores e Ideas',
            tabAbout: 'Acerca de',
            dspPreset: 'Soundbar Preset',
            dspPresetSub: 'Choose Music / Movie / Dialog / Night profile',
            dspMusic: 'Music',
            dspMovie: 'Movie',
            dspDialog: 'Dialog',
            dspNight: 'Night',
            dspCustom: 'Custom',
            eq60: 'EQ 60 Hz (Sub-Bass)',
            eq60Sub: 'Deep bass punch (-9 to +9 dB)',
            eq250: 'EQ 250 Hz (Warmth)',
            eq250Sub: 'Body & warmth (-9 to +9 dB)',
            eq1k: 'EQ 1 kHz (Mid/Vocal)',
            eq1kSub: 'Center vocal range (-9 to +9 dB)',
            eq4k: 'EQ 4 kHz (Clarity)',
            eq4kSub: 'Speech clarity & presence (-9 to +9 dB)',
            eq12k: 'EQ 12 kHz (Treble)',
            eq12kSub: 'High detail & air (-9 to +9 dB)',
            bassBoost: 'Bass Boost',
            bassBoostSub: 'Extra low-end punch (0 / +3 / +6 / +9 dB)',
            dialogBoost: 'Cinema Dialog Mode',
            dialogBoostSub: 'Boost speech clarity & tame low rumble',
            compMode: 'Real-Time Compressor',
            compModeSub: 'Balance loud peaks & quiet whispers',
            compSoft: 'Movie (Soft)',
            compNight: 'Night (Strong)',
            dspReset: 'Reset EQ & DSP',
            dspResetSub: 'Set all EQ bands back to 0 dB (Flat)',
            menuTextSize: 'Tamaño del texto',
            menuTextSizeSub: 'Tamaño de letra dentro del panel del mod',
            menuTextSm: 'Pequeño',
            menuTextMd: 'Medio',
            menuTextLg: 'Grande',
            menuBg: 'Transparencia del menú',
            menuBgSub: 'Cambiar el fondo del panel (Glass / Solid / Oscuro total)',
            menuBgGlass: 'Glass',
            menuBgSolid: 'Solid',
            menuBgOpaque: 'Oscuro total',
            fadeFx: 'Efectos de fundido suaves',
            fadeFxSub: 'Transiciones suaves al abrir/cerrar el menú y los avisos',
            hideShop: 'Ocultar compras / productos',
            hideShopSub: 'Quitar tarjetas de compra y enlaces de producto del video',
            hideWatermark: 'Ocultar marca de agua del canal',
            hideWatermarkSub: 'Quitar el logo pequeño / botón de suscripción de la esquina',
            hideSuper: 'Ocultar Super Thanks / Gift',
            hideSuperSub: 'Limpiar botones de donación y Super Chat del reproductor',
            audioOnly: 'Solo audio (pantalla negra)',
            audioOnlySub: 'Apaga la imagen mientras el audio sigue sonando (tecla 0)',
            audioOnlyHint: 'Solo audio • Pulsa 0 / OK / Atrás para encender la pantalla',
            miniProg: 'Barra mini + SponsorBlock',
            miniProgSub: 'Línea fina de 2px abajo con marcas de segmentos',
            cleanWatch: 'Modo cine (Clean Watch)',
            cleanWatchSub: 'Ocultar título, tarjetas de información y chat en vivo',
            menuAccent: 'Color de acento del menú',
            menuTheme: 'Tema del menú',
            menuThemeSub: 'Elige el tema de color de fondo del panel',
            themeMidnight: 'Midnight',
            themeOcean: 'Ocean',
            themePurple: 'Purple',
            themeCrimson: 'Crimson',
            themeEmerald: 'Emerald',
            menuAccentSub: 'Color del indicador de pestaña activa y de los interruptores',
            accentRed: 'Rojo',
            accentWhite: 'Blanco',
            accentBlue: 'Azul',
            accentGreen: 'Verde',
            accentAmber: 'Ámbar',
            plainLrcSpeed: 'Velocidad de letras sin sincronía',
            plainLrcSpeedSub: 'Para letras de LRCLIB sin marcas de tiempo',
            spdSlow: 'Lento',
            spdNormal: 'Normal',
            spdFast: 'Rápido',
            perfMode: 'Modo rendimiento',
            perfModeSub: 'Intervalo de sondeo para TVs antiguos o nuevos',
            liteAnim: 'Animaciones ligeras (Rendimiento)',
            liteAnimSub: 'Desactivar transiciones, animaciones y sombras',
            devInspect: 'Inspeccionar elemento activo (Debug)',
            devInspectSub: 'Mostrar foco DOM y rutas JSON en pantalla',
            changelog: 'Changelog / Notas de versión',
            changelogSub: 'Ver cambios recientes dentro de la app',
            uaMode: 'Identidad del TV (User-Agent)',
            uaModeSub: 'Cambia a Tizen nativo si 4K/HDR se ve borroso',
            uaCobalt: 'Cobalt',
            uaSamsung: 'Samsung Cobalt 25',
            uaCobalt27: 'Cobalt 27 (Exp)',
            uaNative: 'Tizen nativo',
            uaRestartHint: 'Reinicia la app para aplicar el cambio de UA',
            perfEco: 'Ahorro de energía',
            perfFast: 'Responsivo',
            memClean: 'Modo ahorro de memoria',
            memCleanSub: 'Limpia nodos DOM ocultos y caché con regularidad (Tizen 5.0+)',
            memCleanRun: 'Limpiar memoria ahora',
            memCleanRunSub: 'Vaciar caché de imágenes y memoria temporal',
            diagLog: 'Registro de diagnóstico',
            diagLogSub: 'Muestra los últimos errores del planificador/runtime',
            diagLogEmpty: 'No hay errores registrados.',
            diagLogClear: 'Borrar registro de diagnóstico',
            diagLogClearSub: 'Vaciar el búfer de errores en memoria',
            diagLogCleared: 'Registro de diagnóstico borrado.',
            bugReport: 'Reportar Error',
            bugReportSub: 'Enviar informe por QR de GitHub o Telegram',
            coffee: 'Invítame un café',
            coffeeSub: 'Mostrar código QR de apoyo Buy Me a Coffee',
            coffeeHint: 'Escanea el QR con el móvil • Pulsa OK / Atrás para cerrar',
            coffeeErr: 'No se pudo cargar el QR. Revisa la conexión a internet del TV.',
            memCleanedToast: 'Caché de memoria limpiada',
            checkUpdate: 'Buscar actualizaciones',
            checkUpdateSub: 'Comprobar la última versión en GitHub arifstia/youtube-mod-rust',
            updateChecking: 'Buscando actualizaciones...',
            updateAvail: 'Actualización disponible: v{ver} (instalada v{cur})',
            updateLatest: 'Ya está actualizado (v{cur})',
            updateFail: 'No se pudo comprobar la actualización',
            shortsShow: 'Mostrar Shorts',
            shortsShowSub: 'Recarga la app automáticamente al cambiar',
            shortsAdBlock: 'Bloquear anuncios de Shorts',
            shortsAdBlockSub: 'Saltar automáticamente anuncios Patrocinados dentro de Shorts',
            shortsShownToast: 'Shorts activado — recargando...',
            shortsHiddenToast: 'Shorts oculto — recargando...',
            shortsAdSkipped: 'Anuncio de Shorts saltado',
            hint: 'Flechas: elegir pestaña/opción  •  OK: abrir/cambiar  •  Atrás: volver',
            hintBack: 'OK: cambiar  ·  Atrás: menú principal',
            adBlock: 'Bloquear anuncios',
            adBlockSub: 'Saltar anuncios de video y banners',
            sponsor: 'Saltar segmentos de patrocinio',
            sbSub: 'Saltar promociones dentro del video',
            categories: 'Categorías',
            catSub: 'categorías activas',
            segmentsNow: 'Segmentos activos',
            category: 'Categoría: ',
            back: 'Atrás',
            clock: 'Reloj digital',
            clockSub: 'Reloj en la esquina superior derecha',
            karaoke: 'Modo karaoke',
            karaokeSub: 'Mostrar letras sincronizadas',
            sync: 'Sincronía de letras',
            syncSub: 'Ajustar letras del karaoke (por video)',
            seconds: 's',
            mic: 'Micrófono',
            micSub: 'Audio del micrófono a los altavoces del TV',
            micVol: 'Volumen del micrófono',
            micVolSub: 'Nivel de audio del micrófono',
            micEcho: 'Eco del micrófono',
            micEchoSub: 'Añadir un eco sutil al micrófono',
            vocal: 'Quitar voz',
            vocalSub: 'Eliminar la voz central de la canción',
            vocalStr: 'Fuerza de la voz',
            vocalStrSub: 'Cantidad de reducción de voz central',
            vocalMode: 'Modo de corte de voz',
            vocalModeSub: 'Equilibrado, Agresivo o Total (L-R)',
            vocalModeBalanced: 'Equilibrado',
            vocalModeAggressive: 'Agresivo',
            vocalModeTotal: 'Total',
            lrcRetry: 'Recargar letras (1)',
            lrcRetrySub: 'Volver a buscar letras del video actual · atajo tecla 1',
            lrcSize: 'Tamaño de letras',
            lrcSizeSub: 'Tamaño del texto de letras del karaoke',
            sizeSmall: 'Pequeño',
            sizeMedium: 'Medio',
            sizeLarge: 'Grande',
            dim: 'Atenuar pantalla',
            dimSub: 'Oscurecer el video (apto para OLED)',
            auto: 'Auto',
            quality: 'Calidad de video',
            qualitySub: 'Bloquear la resolución del stream',
            subtitles: 'Subtítulos',
            subsSub: 'Texto de subtítulos del video',
            subsUnavailable: 'No hay subtítulos disponibles para este video',
            autoplay: 'Autoplay siguiente',
            autoplaySub: 'Reproducir el siguiente video automáticamente',
            speed: 'Velocidad de reproducción',
            speedSub: 'Velocidad del video',
            sleep: 'Temporizador de apagado',
            sleepSub: 'Pausa automática tras un tiempo',
            language: 'Idioma',
            thumbQuality: 'Calidad de miniaturas',
            thumbQualitySub: 'Resolución de las miniaturas',
            langSub: 'Idioma del menú de ajustes',
            reset: 'Restablecer ajustes',
            resetSub: 'Borrar todos los ajustes del mod',
            resetConfirm: 'Pulsa OK otra vez en 5s para restablecer todo',
            close: 'Cerrar',
            closeSub: 'Cerrar el menú y volver al video',
            openShorts: 'Abrir Shorts (prueba)',
            openShortsSub: 'Ir directamente a #/shorts',
            shortsDiag: 'Info de diagnóstico',
            shortsOpening: 'Abriendo #/shorts...',
            shortsFailed: 'No se pudo abrir #/shorts',
            on: 'ON',
            off: 'OFF',
            segments: 'segmentos',
            minutes: 'min',
            resetDone: 'Ajustes restablecidos',
            sleepDone: 'Temporizador: video en pausa',
            modSummary: 'Abrir el menú de ajustes de YouTube Mod',
            toastSbSegs: 'SponsorBlock: {n} segmentos',
            toastSbSkip: 'Saltado {cat} ({sec}s) · Rewind: deshacer',
            toastSbOn: 'SponsorBlock: ON',
            toastSbOff: 'SponsorBlock: OFF',
            toastSbUndo: 'Deshacer salto {cat}',
            toastReload: 'Recargando...',
            toastClockOn: 'Reloj: ON',
            toastClockOff: 'Reloj: OFF',
            toastLrcReload: 'Recargando letras...',
            toastLrcSearching: 'Buscando letras...',
            toastLrcNotFound: 'Letras no encontradas',
            toastLrcNoTitle: 'El título del video aún no está listo',
            toastLrcFail: 'No se pudieron cargar las letras',
            toastLrcRetry: ' (reintentando...)',
            toastMicUnavail: 'Micrófono no disponible',
            toastMicFail: 'Fallo del micrófono: ',
            toastVocalNoCtx: 'Fallo al quitar voz: AudioContext no disponible',
            toastVocalCors: 'Fallo al quitar voz en este video (CORS/stream)',
            bufferBoost: 'Búfer agresivo',
            bufferBoostSub: 'Pedir al reproductor precargar más adelante (preload auto)',
            remoteSeek: 'Salto del mando (CH+/RED)',
            remoteSeekSub: 'CH+/CH- o RED salta esta cantidad',
            volBoost: 'Amplificador de volumen',
            volBoostSub: 'Sube vídeos bajos con limitador suave (100% / 125% / 150% / 200%)',
            hideEnds: 'Ocultar pantallas finales',
            hideEndsSub: 'Quitar la sugerencia del final del video',
            hideComments: 'Ocultar comentarios',
            hideCommentsSub: 'Quitar el panel de comentarios y su acceso',
            pillarbox: 'Video con barras (pillarbox)',
            pillarboxSub: 'Mantener la proporción original con barras negras (sin recorte)',
        },
        ja: {
            title: 'YouTube Mod 設定',
            titleMod: 'Mod 設定',
            activeFeatures: '有効機能',
            tabBlock: 'ブロック',
            tabPlay: '再生',
            tabKaraoke: 'カラオケ',
            tabLook: '表示',
            tabShorts: 'サイドバー',
            tabSystem: 'システム',
            tabRecycle: 'Recycle Bin',
            tabAudio: 'Audio DSP',
            tabBug: 'バグ報告と提案',
            tabAbout: '情報',
            dspPreset: 'Soundbar Preset',
            dspPresetSub: 'Choose Music / Movie / Dialog / Night profile',
            dspMusic: 'Music',
            dspMovie: 'Movie',
            dspDialog: 'Dialog',
            dspNight: 'Night',
            dspCustom: 'Custom',
            eq60: 'EQ 60 Hz (Sub-Bass)',
            eq60Sub: 'Deep bass punch (-9 to +9 dB)',
            eq250: 'EQ 250 Hz (Warmth)',
            eq250Sub: 'Body & warmth (-9 to +9 dB)',
            eq1k: 'EQ 1 kHz (Mid/Vocal)',
            eq1kSub: 'Center vocal range (-9 to +9 dB)',
            eq4k: 'EQ 4 kHz (Clarity)',
            eq4kSub: 'Speech clarity & presence (-9 to +9 dB)',
            eq12k: 'EQ 12 kHz (Treble)',
            eq12kSub: 'High detail & air (-9 to +9 dB)',
            bassBoost: 'Bass Boost',
            bassBoostSub: 'Extra low-end punch (0 / +3 / +6 / +9 dB)',
            dialogBoost: 'Cinema Dialog Mode',
            dialogBoostSub: 'Boost speech clarity & tame low rumble',
            compMode: 'Real-Time Compressor',
            compModeSub: 'Balance loud peaks & quiet whispers',
            compSoft: 'Movie (Soft)',
            compNight: 'Night (Strong)',
            dspReset: 'Reset EQ & DSP',
            dspResetSub: 'Set all EQ bands back to 0 dB (Flat)',
            menuTextSize: 'メニュー文字サイズ',
            menuTextSizeSub: 'Mod パネル内の文字サイズ',
            menuTextSm: '小',
            menuTextMd: '中',
            menuTextLg: '大',
            menuBg: 'メニュー透過度',
            menuBgSub: 'パネル背景を変更 (Glass / Solid / 漆黒)',
            menuBgGlass: 'Glass',
            menuBgSolid: 'Solid',
            menuBgOpaque: '漆黒',
            fadeFx: 'フェード効果',
            fadeFxSub: 'メニューとトーストの開閉を滑らかに',
            hideShop: 'ショッピング / 商品を非表示',
            hideShopSub: '動画内のショッピングカードと商品リンクを削除',
            hideWatermark: 'チャンネル透かしを非表示',
            hideWatermarkSub: '隅の小さなロゴ / 登録バッジを削除',
            hideSuper: 'Super Thanks / Gift を非表示',
            hideSuperSub: '再生画面の寄付ボタンと Super Chat を整理',
            audioOnly: '音声のみ（黒画面）',
            audioOnlySub: '音声再生のまま画面を暗転（キー 0）',
            audioOnlyHint: '音声のみ • 0 / OK / 戻る で画面を点灯',
            miniProg: 'ミニ進行バー + SponsorBlock',
            miniProgSub: '画面下の2pxラインにセグメント表示',
            cleanWatch: 'シネマモード（クリーン視聴）',
            cleanWatchSub: 'タイトル・情報カード・ライブチャットを隠す',
            menuAccent: 'アクセントカラー',
            menuTheme: 'メニューテーマ',
            menuThemeSub: 'パネルの背景カラーテーマを選択',
            themeMidnight: 'Midnight',
            themeOcean: 'Ocean',
            themePurple: 'Purple',
            themeCrimson: 'Crimson',
            themeEmerald: 'Emerald',
            menuAccentSub: 'アクティブタブとトグルの色',
            accentRed: '赤',
            accentWhite: '白',
            accentBlue: '青',
            accentGreen: '緑',
            accentAmber: '琥珀',
            plainLrcSpeed: '歌詞スクロール速度',
            plainLrcSpeedSub: 'タイムスタンプなしの LRCLIB 歌詞用',
            spdSlow: '遅い',
            spdNormal: '標準',
            spdFast: '速い',
            perfMode: 'パフォーマンスモード',
            perfModeSub: '旧型/新型 TV のポーリング間隔',
            liteAnim: '軽量アニメーション (パフォーマンス)',
            liteAnimSub: '重い transition / アニメーション / 影を無効化',
            devInspect: 'アクティブ要素を検査 (Debug)',
            devInspectSub: 'DOM フォーカスと JSON キーを緑枠表示',
            changelog: '更新履歴 (Changelog)',
            changelogSub: 'アプリ内で最近の変更を確認',
            uaMode: 'TV識別 (User-Agent)',
            uaModeSub: '4K/HDRがぼやける場合はTizen標準に変更',
            uaCobalt: 'Cobalt',
            uaSamsung: 'Samsung Cobalt 25',
            uaCobalt27: 'Cobalt 27 (Exp)',
            uaNative: 'Tizen標準',
            uaRestartHint: 'UA変更を反映するためアプリを再起動してください',
            perfEco: '省電力',
            perfFast: '高速',
            memClean: 'メモリ節約モード',
            memCleanSub: '隠れた DOM とキャッシュを定期的に整理 (Tizen 5.0+)',
            memCleanRun: '今すぐメモリを整理',
            memCleanRunSub: '画像キャッシュと一時メモリを解放',
            diagLog: '診断ログ',
            diagLogSub: '最新のスケジューラ/実行時エラーを表示',
            diagLogEmpty: 'エラーは記録されていません。',
            diagLogClear: '診断ログを消去',
            diagLogClearSub: 'メモリ内のエラーバッファを消去',
            diagLogCleared: '診断ログを消去しました。',
            bugReport: 'バグ報告',
            bugReportSub: 'GitHub QR または Telegram で報告を送信',
            coffee: 'コーヒーを奢る',
            coffeeSub: 'Buy Me a Coffee の支援 QR を表示',
            coffeeHint: 'スマホで QR をスキャン • OK / 戻る で閉じる',
            coffeeErr: 'QR を読み込めません。TV のインターネット接続を確認してください。',
            memCleanedToast: 'メモリキャッシュを整理しました',
            checkUpdate: '更新を確認',
            checkUpdateSub: 'GitHub arifstia/youtube-mod-rust の最新リリースを確認',
            updateChecking: '更新を確認中...',
            updateAvail: '更新あり: v{ver} (現在 v{cur})',
            updateLatest: '最新です (v{cur})',
            updateFail: '更新の確認に失敗しました',
            shortsShow: 'Shorts を表示',
            shortsShowSub: '切り替えるとアプリを自動再読み込み',
            shortsAdBlock: 'Shorts 広告をブロック',
            shortsAdBlockSub: 'Shorts 内のスポンサー広告を自動スキップ',
            shortsShownToast: 'Shorts 有効 — 再読み込み中...',
            shortsHiddenToast: 'Shorts 非表示 — 再読み込み中...',
            shortsAdSkipped: 'Shorts 広告をスキップ',
            hint: '矢印: タブ/項目を選択  •  OK: 開く/変更  •  戻る: 戻る',
            hintBack: 'OK: 変更  ·  戻る: メインメニュー',
            adBlock: '広告ブロック',
            adBlockSub: '動画広告とバナーをスキップ',
            sponsor: 'スポンサー区間をスキップ',
            sbSub: '動画内の宣伝を飛ばす',
            categories: 'カテゴリ',
            catSub: '有効カテゴリ',
            segmentsNow: '有効セグメント',
            category: 'カテゴリ: ',
            back: '戻る',
            clock: 'デジタル時計',
            clockSub: '右上の時計',
            karaoke: 'カラオケモード',
            karaokeSub: '同期歌詞を表示',
            sync: '歌詞同期',
            syncSub: 'カラオケ歌詞を調整（動画ごと）',
            seconds: '秒',
            mic: 'マイク',
            micSub: 'マイク音声を TV スピーカーへ',
            micVol: 'マイク音量',
            micVolSub: 'マイク音声のレベル',
            micEcho: 'マイクエコー',
            micEchoSub: 'マイクに控えめなエコーを追加',
            vocal: 'ボーカル除去',
            vocalSub: '曲の中央ボーカルを除去',
            vocalStr: 'ボーカル強度',
            vocalStrSub: '中央ボーカルの低減量',
            vocalMode: 'ボーカル除去モード',
            vocalModeSub: 'バランス / 強力 / 完全 (L-R)',
            vocalModeBalanced: 'バランス',
            vocalModeAggressive: '強力',
            vocalModeTotal: '完全',
            lrcRetry: '歌詞を再読み込み (1)',
            lrcRetrySub: '現在の動画の歌詞を再取得 · キー 1',
            lrcSize: '歌詞サイズ',
            lrcSizeSub: 'カラオケ歌詞の文字サイズ',
            sizeSmall: '小',
            sizeMedium: '中',
            sizeLarge: '大',
            dim: '画面減光',
            dimSub: '動画を暗くする（OLED 向け）',
            auto: '自動',
            quality: '動画品質',
            qualitySub: 'ストリーム解像度を固定',
            subtitles: '字幕',
            subsSub: '動画の字幕テキスト',
            subsUnavailable: 'この動画には字幕がありません',
            autoplay: '次の動画を自動再生',
            autoplaySub: '次の動画を自動で再生',
            speed: '再生速度',
            speedSub: '動画の再生速度',
            sleep: 'スリープタイマー',
            sleepSub: '指定時間後に自動で一時停止',
            language: '言語',
            thumbQuality: 'サムネイル品質',
            thumbQualitySub: 'サムネイル画像の解像度',
            langSub: '設定メニューの言語',
            reset: '設定をリセット',
            resetSub: 'Mod の全設定を消去',
            resetConfirm: '5秒以内に OK をもう一度押すと全設定をリセット',
            close: '閉じる',
            closeSub: 'メニューを閉じて動画へ戻る',
            openShorts: 'Shorts を開く（テスト）',
            openShortsSub: '#/shorts へ直接移動',
            shortsDiag: '診断情報',
            shortsOpening: '#/shorts を開いています...',
            shortsFailed: '#/shorts を開けませんでした',
            on: 'ON',
            off: 'OFF',
            segments: '区間',
            minutes: '分',
            resetDone: '設定をリセットしました',
            sleepDone: 'スリープタイマー: 一時停止',
            modSummary: 'YouTube Mod 設定メニューを開く',
            toastSbSegs: 'SponsorBlock: {n} 区間',
            toastSbSkip: '{cat} をスキップ ({sec}秒) · Rewind: 元に戻す',
            toastSbOn: 'SponsorBlock: ON',
            toastSbOff: 'SponsorBlock: OFF',
            toastSbUndo: 'スキップ取消 {cat}',
            toastReload: '再読み込み中...',
            toastClockOn: '時計: ON',
            toastClockOff: '時計: OFF',
            toastLrcReload: '歌詞を再読み込み中...',
            toastLrcSearching: '歌詞を検索中...',
            toastLrcNotFound: '歌詞が見つかりません',
            toastLrcNoTitle: '動画タイトルがまだ取得できていません',
            toastLrcFail: '歌詞の読み込みに失敗しました',
            toastLrcRetry: ' (再試行中...)',
            toastMicUnavail: 'マイクが利用できません',
            toastMicFail: 'マイク失敗: ',
            toastVocalNoCtx: 'ボーカル除去失敗: AudioContext が利用できません',
            toastVocalCors: 'この動画ではボーカル除去に失敗しました (CORS/ストリーム)',
            bufferBoost: '積極バッファリング',
            bufferBoostSub: 'より先まで読み込むよう要求 (preload auto)',
            remoteSeek: 'リモコン早送り幅 (CH+/RED)',
            remoteSeekSub: 'CH+/CH- または RED でこの秒数だけ移動',
            volBoost: '音量ブースト',
            volBoostSub: '小さい音をWeb Audioで増幅 (100% / 125% / 150% / 200%)',
            hideEnds: 'エンド画面を非表示',
            hideEndsSub: '動画末尾の提案オーバーレイを削除',
            hideComments: 'コメントを非表示',
            hideCommentsSub: 'コメントパネルと入口を削除',
            pillarbox: 'ピラーボックス表示',
            pillarboxSub: '黒帯付きで元の縦横比を維持（切れない）',
        },
        ar: {
            title: 'إعدادات YouTube Mod',
            titleMod: 'إعدادات Mod',
            activeFeatures: 'ميزة مفعلة',
            tabBlock: 'الحظر',
            tabPlay: 'التشغيل',
            tabKaraoke: 'كاريوكي',
            tabLook: 'المظهر',
            tabShorts: 'الشريط الجانبي',
            tabSystem: 'النظام',
            tabRecycle: 'Recycle Bin',
            tabAudio: 'Audio DSP',
            tabBug: 'الأخطاء والاقتراحات',
            tabAbout: 'حول',
            dspPreset: 'Soundbar Preset',
            dspPresetSub: 'Choose Music / Movie / Dialog / Night profile',
            dspMusic: 'Music',
            dspMovie: 'Movie',
            dspDialog: 'Dialog',
            dspNight: 'Night',
            dspCustom: 'Custom',
            eq60: 'EQ 60 Hz (Sub-Bass)',
            eq60Sub: 'Deep bass punch (-9 to +9 dB)',
            eq250: 'EQ 250 Hz (Warmth)',
            eq250Sub: 'Body & warmth (-9 to +9 dB)',
            eq1k: 'EQ 1 kHz (Mid/Vocal)',
            eq1kSub: 'Center vocal range (-9 to +9 dB)',
            eq4k: 'EQ 4 kHz (Clarity)',
            eq4kSub: 'Speech clarity & presence (-9 to +9 dB)',
            eq12k: 'EQ 12 kHz (Treble)',
            eq12kSub: 'High detail & air (-9 to +9 dB)',
            bassBoost: 'Bass Boost',
            bassBoostSub: 'Extra low-end punch (0 / +3 / +6 / +9 dB)',
            dialogBoost: 'Cinema Dialog Mode',
            dialogBoostSub: 'Boost speech clarity & tame low rumble',
            compMode: 'Real-Time Compressor',
            compModeSub: 'Balance loud peaks & quiet whispers',
            compSoft: 'Movie (Soft)',
            compNight: 'Night (Strong)',
            dspReset: 'Reset EQ & DSP',
            dspResetSub: 'Set all EQ bands back to 0 dB (Flat)',
            menuTextSize: 'حجم خط القائمة',
            menuTextSizeSub: 'حجم النص داخل لوحة الـ Mod',
            menuTextSm: 'صغير',
            menuTextMd: 'متوسط',
            menuTextLg: 'كبير',
            menuBg: 'شفافية القائمة',
            menuBgSub: 'تغيير خلفية اللوحة (Glass / Solid / أسود حالك)',
            menuBgGlass: 'Glass',
            menuBgSolid: 'Solid',
            menuBgOpaque: 'أسود حالك',
            fadeFx: 'تأثيرات التلاشي',
            fadeFxSub: 'انتقالات ناعمة عند فتح/إغلاق القائمة والتنبيهات',
            hideShop: 'إخفاء التسوق / المنتجات',
            hideShopSub: 'إزالة بطاقات التسوق وروابط المنتجات من الفيديو',
            hideWatermark: 'إخفاء العلامة المائية للقناة',
            hideWatermarkSub: 'إزالة الشعار الصغير / شارة الاشتراك من الزاوية',
            hideSuper: 'إخفاء Super Thanks / Gift',
            hideSuperSub: 'تنظيف أزرار التبرع و Super Chat من شاشة التشغيل',
            audioOnly: 'صوت فقط (شاشة سوداء)',
            audioOnlySub: 'إطفاء الصورة مع استمرار الصوت (المفتاح 0)',
            audioOnlyHint: 'صوت فقط • اضغط 0 / OK / رجوع لإضاءة الشاشة',
            miniProg: 'شريط التقدم المصغر + SponsorBlock',
            miniProgSub: 'خط رفيع 2px أسفل الشاشة مع علامات المقاطع',
            cleanWatch: 'وضع السينما (Clean Watch)',
            cleanWatchSub: 'إخفاء العنوان وبطاقات المعلومات والدردشة المباشرة',
            menuAccent: 'لون تمييز القائمة',
            menuTheme: 'سمة القائمة',
            menuThemeSub: 'اختر سمة لون خلفية اللوحة',
            themeMidnight: 'Midnight',
            themeOcean: 'Ocean',
            themePurple: 'Purple',
            themeCrimson: 'Crimson',
            themeEmerald: 'Emerald',
            menuAccentSub: 'لون مؤشر التبويب النشط والمفاتيح',
            accentRed: 'أحمر',
            accentWhite: 'أبيض',
            accentBlue: 'أزرق',
            accentGreen: 'أخضر',
            accentAmber: 'كهرماني',
            plainLrcSpeed: 'سرعة تمرير الكلمات',
            plainLrcSpeedSub: 'لكلمات LRCLIB بدون توقيتات',
            spdSlow: 'بطيء',
            spdNormal: 'عادي',
            spdFast: 'سريع',
            perfMode: 'وضع الأداء',
            perfModeSub: 'فترة الفحص لأجهزة TV القديمة مقابل الحديثة',
            liteAnim: 'رسوم متحركة أخف (الأداء)',
            liteAnimSub: 'تعطيل الانتقالات والظلال الثقيلة',
            devInspect: 'فحص العنصر النشط (Debug)',
            devInspectSub: 'عرض تركيز DOM ومسارات JSON',
            changelog: 'سجل التغييرات',
            changelogSub: 'عرض التغييرات الأخيرة داخل التطبيق',
            uaMode: 'هوية التلفاز (User-Agent)',
            uaModeSub: 'اختر Tizen الأصلي إذا بدت دقة 4K/HDR غير واضحة',
            uaCobalt: 'Cobalt',
            uaSamsung: 'Samsung Cobalt 25',
            uaCobalt27: 'Cobalt 27 (Exp)',
            uaNative: 'Tizen الأصلي',
            uaRestartHint: 'أعد تشغيل التطبيق لتطبيق تغيير الهوية',
            perfEco: 'توفير الطاقة',
            perfFast: 'سريع الاستجابة',
            memClean: 'وضع توفير الذاكرة',
            memCleanSub: 'تنظيف عناصر DOM المخفية والذاكرة المؤقتة دوريًا (Tizen 5.0+)',
            memCleanRun: 'تنظيف الذاكرة الآن',
            memCleanRunSub: 'مسح ذاكرة الصور المؤقتة والذاكرة العابرة',
            diagLog: 'سجل التشخيص',
            diagLogSub: 'عرض آخر أخطاء المجدول/التشغيل',
            diagLogEmpty: 'لا توجد أخطاء مسجلة.',
            diagLogClear: 'مسح سجل التشخيص',
            diagLogClearSub: 'تفريغ مخزن الأخطاء في الذاكرة',
            diagLogCleared: 'تم مسح سجل التشخيص.',
            bugReport: 'الإبلاغ عن خطأ',
            bugReportSub: 'إرسال التقرير عبر QR GitHub أو Telegram',
            coffee: 'ادعم المشروع',
            coffeeSub: 'عرض رمز QR للدعم Buy Me a Coffee',
            coffeeHint: 'امسح الرمز بالهاتف • اضغط OK / رجوع للإغلاق',
            coffeeErr: 'تعذر تحميل رمز QR. تحقق من الاتصال بالإنترنت.',
            memCleanedToast: 'تم تنظيف ذاكرة التخزين',
            checkUpdate: 'التحقق من التحديثات',
            checkUpdateSub: 'فحص أحدث إصدار على GitHub arifstia/youtube-mod-rust',
            updateChecking: 'جارٍ التحقق من التحديثات...',
            updateAvail: 'تحديث متاح: v{ver} (المثبت v{cur})',
            updateLatest: 'لديك أحدث إصدار (v{cur})',
            updateFail: 'فشل التحقق من التحديثات',
            shortsShow: 'إظهار Shorts',
            shortsShowSub: 'إعادة تحميل التطبيق تلقائيًا عند التبديل',
            shortsAdBlock: 'حظر إعلانات Shorts',
            shortsAdBlockSub: 'تخطي إعلانات الرعاة داخل Shorts تلقائيًا',
            shortsShownToast: 'Shorts مفعل — إعادة تحميل...',
            shortsHiddenToast: 'Shorts مخفي — إعادة تحميل...',
            shortsAdSkipped: 'تم تخطي إعلان Shorts',
            hint: 'الأسهم: تنقل  •  OK: فتح/تغيير  •  رجوع: العودة',
            hintBack: 'OK: تغيير  ·  رجوع: القائمة الرئيسية',
            adBlock: 'حظر الإعلانات',
            adBlockSub: 'تخطي إعلانات الفيديو واللافتات',
            sponsor: 'تخطي مقاطع الرعاة',
            sbSub: 'القفز فوق الإعلانات داخل الفيديو',
            categories: 'الفئات',
            catSub: 'فئات نشطة',
            segmentsNow: 'المقاطع النشطة',
            category: 'الفئة: ',
            back: 'رجوع',
            clock: 'الساعة الرقمية',
            clockSub: 'الساعة في الزاوية العلوية اليمنى',
            karaoke: 'وضع الكاريوكي',
            karaokeSub: 'عرض الكلمات المتزامنة',
            sync: 'مزامنة الكلمات',
            syncSub: 'ضبط كلمات الكاريوكي (لكل فيديو)',
            seconds: 'ث',
            mic: 'الميكروفون',
            micSub: 'صوت الميكروفون إلى سماعات التلفاز',
            micVol: 'مستوى الميكروفون',
            micVolSub: 'مستوى صوت الميكروفون',
            micEcho: 'صدى الميكروفون',
            micEchoSub: 'إضافة تأثير صدى خفيف للميكروفون',
            vocal: 'إزالة الصوت الغنائي',
            vocalSub: 'إزالة الصوت الغنائي من منتصف الأغنية',
            vocalStr: 'قوة إزالة الصوت',
            vocalStrSub: 'مقدار خفض الصوت الغنائي المركزي',
            vocalMode: 'وضع قطع الصوت',
            vocalModeSub: 'متوازن أو قوي أو كلي (L-R)',
            vocalModeBalanced: 'متوازن',
            vocalModeAggressive: 'قوي',
            vocalModeTotal: 'كلي',
            lrcRetry: 'إعادة تحميل الكلمات (1)',
            lrcRetrySub: 'إعادة جلب كلمات الفيديو الحالي · اختصار المفتاح 1',
            lrcSize: 'حجم الكلمات',
            lrcSizeSub: 'حجم نص كلمات الكاريوكي',
            sizeSmall: 'صغير',
            sizeMedium: 'متوسط',
            sizeLarge: 'كبير',
            dim: 'تعتيم الشاشة',
            dimSub: 'تعتيم الفيديو (مناسب لـ OLED)',
            auto: 'تلقائي',
            quality: 'جودة الفيديو',
            qualitySub: 'تثبيت دقة البث',
            subtitles: 'الترجمة',
            subsSub: 'نص الترجمة للفيديو',
            subsUnavailable: 'لا توجد ترجمة لهذا الفيديو',
            autoplay: 'تشغيل تلقائي للتالي',
            autoplaySub: 'تشغيل الفيديو التالي تلقائيًا',
            speed: 'سرعة التشغيل',
            speedSub: 'سرعة تشغيل الفيديو',
            sleep: 'مؤقت النوم',
            sleepSub: 'إيقاف تلقائي بعد مدة',
            language: 'اللغة',
            thumbQuality: 'جودة الصور المصغرة',
            thumbQualitySub: 'دقة الصور المصغرة للفيديو',
            langSub: 'لغة قائمة الإعدادات',
            reset: 'إعادة ضبط الإعدادات',
            resetSub: 'مسح كل إعدادات الـ Mod',
            resetConfirm: 'اضغط OK مرة أخرى خلال 5 ثوانٍ لإعادة ضبط كل الإعدادات',
            close: 'إغلاق',
            closeSub: 'إغلاق القائمة والعودة إلى الفيديو',
            openShorts: 'فتح Shorts (تجربة)',
            openShortsSub: 'الانتقال مباشرة إلى #/shorts',
            shortsDiag: 'معلومات التشخيص',
            shortsOpening: 'جارٍ فتح #/shorts...',
            shortsFailed: 'فشل فتح #/shorts',
            on: 'مفعل',
            off: 'إيقاف',
            segments: 'مقاطع',
            minutes: 'د',
            resetDone: 'تمت إعادة ضبط الإعدادات',
            sleepDone: 'مؤقت النوم: تم إيقاف الفيديو',
            modSummary: 'فتح قائمة إعدادات YouTube Mod',
            toastSbSegs: 'SponsorBlock: {n} مقطع',
            toastSbSkip: 'تم تخطي {cat} ({sec}ث) · Rewind: تراجع',
            toastSbOn: 'SponsorBlock: مفعل',
            toastSbOff: 'SponsorBlock: إيقاف',
            toastSbUndo: 'تراجع عن تخطي {cat}',
            toastReload: 'إعادة التحميل...',
            toastClockOn: 'الساعة: مفعل',
            toastClockOff: 'الساعة: إيقاف',
            toastLrcReload: 'إعادة تحميل الكلمات...',
            toastLrcSearching: 'البحث عن الكلمات...',
            toastLrcNotFound: 'لم يتم العثور على الكلمات',
            toastLrcNoTitle: 'عنوان الفيديو غير جاهز بعد',
            toastLrcFail: 'فشل تحميل الكلمات',
            toastLrcRetry: ' (إعادة المحاولة...)',
            toastMicUnavail: 'الميكروفون غير متاح',
            toastMicFail: 'فشل الميكروفون: ',
            toastVocalNoCtx: 'فشل قطع الصوت: AudioContext غير متاح',
            toastVocalCors: 'فشل قطع الصوت في هذا الفيديو (CORS/بث)',
            bufferBoost: 'تخزين مؤقت مكثف',
            bufferBoostSub: 'طلب تحميل المزيد مسبقًا (preload auto)',
            remoteSeek: 'خطوة القفز (CH+/RED)',
            remoteSeekSub: 'CH+/CH- أو RED يقفز بهذه المدة',
            volBoost: 'مضخم الصوت',
            volBoostSub: 'رفع الصوت المنخفض بلطف عبر Web Audio (100% / 125% / 150% / 200%)',
            hideEnds: 'إخفاء شاشات النهاية',
            hideEndsSub: 'إزالة اقتراحات نهاية الفيديو',
            hideComments: 'إخفاء التعليقات',
            hideCommentsSub: 'إزالة لوحة التعليقات ونقطة الدخول إليها',
            pillarbox: 'أشرطة جانبية (Pillarbox)',
            pillarboxSub: 'الحفاظ على نسبة العرض الأصلية مع أشرطة سوداء (بدون قص)',
        },
        vi: {
            title: 'Cài đặt YouTube Mod',
            titleMod: 'Cài đặt Mod',
            activeFeatures: 'tính năng đang bật',
            tabBlock: 'Chặn',
            tabPlay: 'Phát',
            tabKaraoke: 'Karaoke',
            tabLook: 'Hiển thị',
            tabShorts: 'Thanh bên',
            tabSystem: 'Hệ thống',
            tabRecycle: 'Recycle Bin',
            tabAudio: 'Audio DSP',
            tabBug: 'Báo lỗi & Góp ý',
            tabAbout: 'Giới thiệu',
            dspPreset: 'Soundbar Preset',
            dspPresetSub: 'Choose Music / Movie / Dialog / Night profile',
            dspMusic: 'Music',
            dspMovie: 'Movie',
            dspDialog: 'Dialog',
            dspNight: 'Night',
            dspCustom: 'Custom',
            eq60: 'EQ 60 Hz (Sub-Bass)',
            eq60Sub: 'Deep bass punch (-9 to +9 dB)',
            eq250: 'EQ 250 Hz (Warmth)',
            eq250Sub: 'Body & warmth (-9 to +9 dB)',
            eq1k: 'EQ 1 kHz (Mid/Vocal)',
            eq1kSub: 'Center vocal range (-9 to +9 dB)',
            eq4k: 'EQ 4 kHz (Clarity)',
            eq4kSub: 'Speech clarity & presence (-9 to +9 dB)',
            eq12k: 'EQ 12 kHz (Treble)',
            eq12kSub: 'High detail & air (-9 to +9 dB)',
            bassBoost: 'Bass Boost',
            bassBoostSub: 'Extra low-end punch (0 / +3 / +6 / +9 dB)',
            dialogBoost: 'Cinema Dialog Mode',
            dialogBoostSub: 'Boost speech clarity & tame low rumble',
            compMode: 'Real-Time Compressor',
            compModeSub: 'Balance loud peaks & quiet whispers',
            compSoft: 'Movie (Soft)',
            compNight: 'Night (Strong)',
            dspReset: 'Reset EQ & DSP',
            dspResetSub: 'Set all EQ bands back to 0 dB (Flat)',
            menuTextSize: 'Cỡ chữ menu',
            menuTextSizeSub: 'Cỡ chữ bên trong bảng Mod',
            menuTextSm: 'Nhỏ',
            menuTextMd: 'Vừa',
            menuTextLg: 'Lớn',
            menuBg: 'Độ trong của menu',
            menuBgSub: 'Đổi nền bảng Mod (Glass / Solid / Tối đặc)',
            menuBgGlass: 'Glass',
            menuBgSolid: 'Solid',
            menuBgOpaque: 'Tối đặc',
            fadeFx: 'Hiệu ứng mờ dần',
            fadeFxSub: 'Chuyển cảnh mượt khi mở/đóng menu và thông báo',
            hideShop: 'Ẩn mua sắm / sản phẩm',
            hideShopSub: 'Bỏ thẻ mua sắm & liên kết sản phẩm trong video',
            hideWatermark: 'Ẩn logo kênh',
            hideWatermarkSub: 'Bỏ logo nhỏ / huy hiệu đăng ký ở góc video',
            hideSuper: 'Ẩn Super Thanks / Gift',
            hideSuperSub: 'Dọn nút ủng hộ & Super Chat trên màn hình phát',
            audioOnly: 'Chỉ âm thanh (Màn hình đen)',
            audioOnlySub: 'Tắt hình khi vẫn nghe nhạc (Phím 0)',
            audioOnlyHint: 'Chỉ âm thanh • Nhấn 0 / OK / Lùi để bật lại màn hình',
            miniProg: 'Thanh tiến trình mini + SponsorBlock',
            miniProgSub: 'Vạch mảnh 2px ở đáy màn hình kèm điểm phân đoạn',
            cleanWatch: 'Chế độ rạp chiếu phim (Clean Watch)',
            cleanWatchSub: 'Ẩn tiêu đề, thẻ thông tin & trò chuyện trực tiếp',
            menuAccent: 'Màu nhấn menu',
            menuTheme: 'Chủ đề menu',
            menuThemeSub: 'Chọn tông màu nền cho bảng Mod',
            themeMidnight: 'Midnight',
            themeOcean: 'Ocean',
            themePurple: 'Purple',
            themeCrimson: 'Crimson',
            themeEmerald: 'Emerald',
            menuAccentSub: 'Màu chỉ báo thẻ đang chọn & công tắc',
            accentRed: 'Đỏ',
            accentWhite: 'Trắng',
            accentBlue: 'Xanh dương',
            accentGreen: 'Xanh lá',
            accentAmber: 'Hổ phách',
            plainLrcSpeed: 'Tốc độ cuộn lời đơn giản',
            plainLrcSpeedSub: 'Dành cho lời LRCLIB không có mốc thời gian',
            spdSlow: 'Chậm',
            spdNormal: 'Bình thường',
            spdFast: 'Nhanh',
            perfMode: 'Chế độ hiệu năng',
            perfModeSub: 'Khoảng kiểm tra cho TV cũ / mới',
            liteAnim: 'Hiệu ứng nhẹ (Hiệu năng)',
            liteAnimSub: 'Tắt transition, animation & bóng đổ nặng',
            devInspect: 'Kiểm tra phần tử đang chọn (Debug)',
            devInspectSub: 'Hiện khung xanh DOM focus & đường dẫn JSON',
            changelog: 'Nhật ký thay đổi (Changelog)',
            changelogSub: 'Xem các thay đổi gần đây trong ứng dụng',
            uaMode: 'Định danh TV (User-Agent)',
            uaModeSub: 'Chọn Tizen gốc nếu 4K/HDR trông mờ',
            uaCobalt: 'Cobalt',
            uaSamsung: 'Samsung Cobalt 25',
            uaCobalt27: 'Cobalt 27 (Exp)',
            uaNative: 'Tizen gốc',
            uaRestartHint: 'Mở lại ứng dụng để áp dụng thay đổi UA',
            perfEco: 'Tiết kiệm điện',
            perfFast: 'Phản hồi nhanh',
            memClean: 'Chế độ tiết kiệm bộ nhớ',
            memCleanSub: 'Dọn DOM ẩn & bộ đệm định kỳ (Tizen 5.0+)',
            memCleanRun: 'Dọn bộ nhớ ngay',
            memCleanRunSub: 'Xóa bộ đệm ảnh & bộ nhớ tạm',
            diagLog: 'Nhật ký chẩn đoán',
            diagLogSub: 'Hiển thị lỗi scheduler/runtime gần nhất',
            diagLogEmpty: 'Không có lỗi nào được ghi.',
            diagLogClear: 'Xóa nhật ký chẩn đoán',
            diagLogClearSub: 'Làm trống bộ đệm lỗi trong bộ nhớ',
            diagLogCleared: 'Đã xóa nhật ký chẩn đoán.',
            bugReport: 'Báo lỗi',
            bugReportSub: 'Gửi báo cáo qua QR GitHub hoặc Telegram',
            coffee: 'Mời cà phê',
            coffeeSub: 'Hiển thị mã QR ủng hộ Buy Me a Coffee',
            coffeeHint: 'Quét QR bằng điện thoại • Nhấn OK / Lùi để đóng',
            coffeeErr: 'Không tải được QR. Kiểm tra kết nối internet của TV.',
            memCleanedToast: 'Đã dọn bộ đệm bộ nhớ',
            checkUpdate: 'Kiểm tra phiên bản mới',
            checkUpdateSub: 'Kiểm tra bản phát hành mới nhất trên GitHub arifstia/youtube-mod-rust',
            updateChecking: 'Đang kiểm tra cập nhật...',
            updateAvail: 'Có bản cập nhật: v{ver} (đang cài v{cur})',
            updateLatest: 'Đã là phiên bản mới nhất (v{cur})',
            updateFail: 'Không kiểm tra được cập nhật',
            shortsShow: 'Hiện Shorts',
            shortsShowSub: 'Tự động tải lại ứng dụng khi thay đổi',
            shortsAdBlock: 'Chặn quảng cáo Shorts',
            shortsAdBlockSub: 'Tự động bỏ qua quảng cáo Tài trợ trong Shorts',
            shortsShownToast: 'Đã bật Shorts — đang tải lại...',
            shortsHiddenToast: 'Đã ẩn Shorts — đang tải lại...',
            shortsAdSkipped: 'Đã bỏ qua quảng cáo Shorts',
            hint: 'Mũi tên: chọn thẻ/tùy chọn  •  OK: mở/đổi  •  Lùi: quay lại',
            hintBack: 'OK: đổi  ·  Lùi: menu chính',
            adBlock: 'Chặn quảng cáo',
            adBlockSub: 'Bỏ qua quảng cáo video và banner',
            sponsor: 'Bỏ qua đoạn tài trợ',
            sbSub: 'Bỏ qua đoạn quảng cáo trong video',
            categories: 'Danh mục',
            catSub: 'danh mục đang bật',
            segmentsNow: 'Đoạn đang bật',
            category: 'Danh mục: ',
            back: 'Quay lại',
            clock: 'Đồng hồ số',
            clockSub: 'Đồng hồ ở góc trên bên phải',
            karaoke: 'Chế độ karaoke',
            karaokeSub: 'Hiển thị lời đồng bộ',
            sync: 'Đồng bộ lời',
            syncSub: 'Dịch lời karaoke (theo từng video)',
            seconds: 'giây',
            mic: 'Micro',
            micSub: 'Tiếng micro ra loa TV',
            micVol: 'Âm lượng micro',
            micVolSub: 'Mức âm lượng micro',
            micEcho: 'Vang micro',
            micEchoSub: 'Thêm hiệu ứng vang nhẹ cho micro',
            vocal: 'Tách giọng hát',
            vocalSub: 'Loại bỏ giọng hát chính của bài',
            vocalStr: 'Độ mạnh giọng hát',
            vocalStrSub: 'Mức giảm giọng hát chính',
            vocalMode: 'Chế độ tách giọng',
            vocalModeSub: 'Cân bằng, Mạnh, hoặc Tối đa (L-R)',
            vocalModeBalanced: 'Cân bằng',
            vocalModeAggressive: 'Mạnh',
            vocalModeTotal: 'Tối đa',
            lrcRetry: 'Tải lại lời (1)',
            lrcRetrySub: 'Tìm lại lời cho video hiện tại · phím tắt 1',
            lrcSize: 'Cỡ lời',
            lrcSizeSub: 'Cỡ chữ lời karaoke',
            sizeSmall: 'Nhỏ',
            sizeMedium: 'Vừa',
            sizeLarge: 'Lớn',
            dim: 'Làm tối màn hình',
            dimSub: 'Làm tối video (an toàn cho OLED)',
            auto: 'Tự động',
            quality: 'Chất lượng video',
            qualitySub: 'Khóa độ phân giải luồng',
            subtitles: 'Phụ đề',
            subsSub: 'Văn bản phụ đề video',
            subsUnavailable: 'Video này không có phụ đề',
            autoplay: 'Tự phát tiếp',
            autoplaySub: 'Tự động phát video tiếp theo',
            speed: 'Tốc độ phát',
            speedSub: 'Tốc độ phát video',
            sleep: 'Hẹn giờ tắt',
            sleepSub: 'Tự tạm dừng sau một khoảng thời gian',
            language: 'Ngôn ngữ',
            thumbQuality: 'Chất lượng ảnh thu nhỏ',
            thumbQualitySub: 'Độ phân giải ảnh thu nhỏ video',
            langSub: 'Ngôn ngữ menu cài đặt',
            reset: 'Đặt lại cài đặt',
            resetSub: 'Xóa toàn bộ cài đặt Mod',
            resetConfirm: 'Nhấn OK lần nữa trong 5 giây để đặt lại tất cả',
            close: 'Đóng',
            closeSub: 'Đóng menu và quay lại video',
            openShorts: 'Mở Shorts (Thử)',
            openShortsSub: 'Điều hướng trực tiếp đến #/shorts',
            shortsDiag: 'Thông tin chẩn đoán',
            shortsOpening: 'Đang mở #/shorts...',
            shortsFailed: 'Không mở được #/shorts',
            on: 'BẬT',
            off: 'TẮT',
            segments: 'đoạn',
            minutes: 'phút',
            resetDone: 'Đã đặt lại cài đặt',
            sleepDone: 'Hẹn giờ: đã tạm dừng video',
            modSummary: 'Mở menu cài đặt YouTube Mod',
            toastSbSegs: 'SponsorBlock: {n} đoạn',
            toastSbSkip: 'Bỏ qua {cat} ({sec} giây) · Rewind: hoàn tác',
            toastSbOn: 'SponsorBlock: BẬT',
            toastSbOff: 'SponsorBlock: TẮT',
            toastSbUndo: 'Hoàn tác bỏ qua {cat}',
            toastReload: 'Đang tải lại...',
            toastClockOn: 'Đồng hồ: BẬT',
            toastClockOff: 'Đồng hồ: TẮT',
            toastLrcReload: 'Đang tải lại lời...',
            toastLrcSearching: 'Đang tìm lời...',
            toastLrcNotFound: 'Không tìm thấy lời',
            toastLrcNoTitle: 'Chưa lấy được tiêu đề video',
            toastLrcFail: 'Không tải được lời',
            toastLrcRetry: ' (đang thử lại...)',
            toastMicUnavail: 'Micro không khả dụng',
            toastMicFail: 'Micro lỗi: ',
            toastVocalNoCtx: 'Tách giọng lỗi: AudioContext không khả dụng',
            toastVocalCors: 'Tách giọng lỗi trên video này (CORS/luồng)',
            bufferBoost: 'Đệm mạnh',
            bufferBoostSub: 'Yêu cầu video tải trước nhiều hơn (preload auto)',
            remoteSeek: 'Bước nhảy CH+/RED',
            remoteSeekSub: 'CH+/CH- hoặc RED nhảy đúng chừng này',
            volBoost: 'Tăng âm lượng (Booster)',
            volBoostSub: 'Tăng tiếng video nhỏ bằng Web Audio (100% / 125% / 150% / 200%)',
            hideEnds: 'Ẩn màn hình cuối',
            hideEndsSub: 'Bỏ chồng đề xuất ở cuối video',
            hideComments: 'Ẩn bình luận',
            hideCommentsSub: 'Bỏ bảng bình luận và điểm truy cập',
            pillarbox: 'Video có viền (pillarbox)',
            pillarboxSub: 'Giữ đúng tỷ lệ gốc với viền đen (không cắt)',
        },
        th: {
            title: 'การตั้งค่า YouTube Mod',
            titleMod: 'ตั้งค่า Mod',
            activeFeatures: 'ฟีเจอร์ที่เปิด',
            tabBlock: 'บล็อก',
            tabPlay: 'เล่น',
            tabKaraoke: 'คาราโอเกะ',
            tabLook: 'หน้าตา',
            tabShorts: 'แท็บด้านข้าง',
            tabSystem: 'ระบบ',
            tabRecycle: 'Recycle Bin',
            tabAudio: 'Audio DSP',
            tabBug: 'แจ้งบั๊กและข้อเสนอแนะ',
            tabAbout: 'เกี่ยวกับ',
            dspPreset: 'Soundbar Preset',
            dspPresetSub: 'Choose Music / Movie / Dialog / Night profile',
            dspMusic: 'Music',
            dspMovie: 'Movie',
            dspDialog: 'Dialog',
            dspNight: 'Night',
            dspCustom: 'Custom',
            eq60: 'EQ 60 Hz (Sub-Bass)',
            eq60Sub: 'Deep bass punch (-9 to +9 dB)',
            eq250: 'EQ 250 Hz (Warmth)',
            eq250Sub: 'Body & warmth (-9 to +9 dB)',
            eq1k: 'EQ 1 kHz (Mid/Vocal)',
            eq1kSub: 'Center vocal range (-9 to +9 dB)',
            eq4k: 'EQ 4 kHz (Clarity)',
            eq4kSub: 'Speech clarity & presence (-9 to +9 dB)',
            eq12k: 'EQ 12 kHz (Treble)',
            eq12kSub: 'High detail & air (-9 to +9 dB)',
            bassBoost: 'Bass Boost',
            bassBoostSub: 'Extra low-end punch (0 / +3 / +6 / +9 dB)',
            dialogBoost: 'Cinema Dialog Mode',
            dialogBoostSub: 'Boost speech clarity & tame low rumble',
            compMode: 'Real-Time Compressor',
            compModeSub: 'Balance loud peaks & quiet whispers',
            compSoft: 'Movie (Soft)',
            compNight: 'Night (Strong)',
            dspReset: 'Reset EQ & DSP',
            dspResetSub: 'Set all EQ bands back to 0 dB (Flat)',
            menuTextSize: 'ขนาดตัวอักษรเมนู',
            menuTextSizeSub: 'ขนาดตัวอักษรในแผง Mod',
            menuTextSm: 'เล็ก',
            menuTextMd: 'กลาง',
            menuTextLg: 'ใหญ่',
            menuBg: 'ความโปร่งแสงเมนู',
            menuBgSub: 'เปลี่ยนพื้นหลังแผง Mod (Glass / Solid / ดำสนิท)',
            menuBgGlass: 'Glass',
            menuBgSolid: 'Solid',
            menuBgOpaque: 'ดำสนิท',
            fadeFx: 'เอฟเฟกต์เฟด',
            fadeFxSub: 'การเปลี่ยนผ่านนุ่มนวลตอนเปิด/ปิดเมนูและการแจ้งเตือน',
            hideShop: 'ซ่อนช้อปปิ้ง / สินค้า',
            hideShopSub: 'ลบการ์ดช้อปปิ้งและลิงก์สินค้าในวิดีโอ',
            hideWatermark: 'ซ่อนลายน้ำช่อง',
            hideWatermarkSub: 'ลบโลโก้เล็ก / ป้ายสมัคร會員 ที่มุมวิดีโอ',
            hideSuper: 'ซ่อน Super Thanks / Gift',
            hideSuperSub: 'ล้างปุ่มโดเนทและ Super Chat บนหน้าจอเล่น',
            audioOnly: 'โหมดเสียงอย่างเดียว (จอดำ)',
            audioOnlySub: 'ปิดภาพแต่เสียงยังเล่นต่อ (ปุ่ม 0)',
            audioOnlyHint: 'เสียงเท่านั้น • กด 0 / OK / ย้อนกลับ เพื่อเปิดจอ',
            miniProg: 'แถบความคืบหน้าย่อ + SponsorBlock',
            miniProgSub: 'เส้นบาง 2px ใต้จอพร้อมจุดแบ่งช่วง',
            cleanWatch: 'โหมดโรงหนัง (Clean Watch)',
            cleanWatchSub: 'ซ่อนชื่อเรื่อง การ์ดข้อมูล และแชทสด',
            menuAccent: 'สีเน้นเมนู',
            menuTheme: 'ธีมเมนู',
            menuThemeSub: 'เลือกโทนสีพื้นหลังแผง Mod',
            themeMidnight: 'Midnight',
            themeOcean: 'Ocean',
            themePurple: 'Purple',
            themeCrimson: 'Crimson',
            themeEmerald: 'Emerald',
            menuAccentSub: 'สีตัวชี้แท็บที่เลือกและสวิตช์',
            accentRed: 'แดง',
            accentWhite: 'ขาว',
            accentBlue: 'น้ำเงิน',
            accentGreen: 'เขียว',
            accentAmber: 'อำพัน',
            plainLrcSpeed: 'ความเร็วเลื่อนเนื้อเพลง',
            plainLrcSpeedSub: 'สำหรับเนื้อเพลง LRCLIB ที่ไม่มีเวลา',
            spdSlow: 'ช้า',
            spdNormal: 'ปกติ',
            spdFast: 'เร็ว',
            perfMode: 'โหมดประสิทธิภาพ',
            perfModeSub: 'ช่วงตรวจสอบสำหรับทีวีเก่า/ใหม่',
            liteAnim: 'แอนิเมชันเบา (ประสิทธิภาพ)',
            liteAnimSub: 'ปิด transition แอนิเมชัน และเงาหนักๆ',
            devInspect: 'ตรวจสอบองค์ประกอบที่เลือก (Debug)',
            devInspectSub: 'แสดงกรอบเขียว DOM focus และ JSON path',
            changelog: 'บันทึกการเปลี่ยนแปลง (Changelog)',
            changelogSub: 'ดูการอัปเดตล่าสุดภายในแอป',
            uaMode: 'ข้อมูลตัวตนทีวี (User-Agent)',
            uaModeSub: 'เปลี่ยนเป็น Tizen ดั้งเดิมหาก 4K/HDR ดูไม่คม',
            uaCobalt: 'Cobalt',
            uaSamsung: 'Samsung Cobalt 25',
            uaCobalt27: 'Cobalt 27 (Exp)',
            uaNative: 'Tizen ดั้งเดิม',
            uaRestartHint: 'เปิดแอปใหม่เพื่อให้การเปลี่ยน UA มีผล',
            perfEco: 'ประหยัดไฟ',
            perfFast: 'ตอบสนองไว',
            memClean: 'โหมดประหยัดหน่วยความจำ',
            memCleanSub: 'ล้าง DOM ที่ซ่อนและแคชเป็นระยะ (Tizen 5.0+)',
            memCleanRun: 'ล้างหน่วยความจำตอนนี้',
            memCleanRunSub: 'เคลียร์แคชภาพและหน่วยความจำชั่วคราว',
            diagLog: 'บันทึกวินิจฉัย',
            diagLogSub: 'แสดงข้อผิดพลาดล่าสุดของ scheduler/runtime',
            diagLogEmpty: 'ไม่มีข้อผิดพลาดที่บันทึกไว้',
            diagLogClear: 'ล้างบันทึกวินิจฉัย',
            diagLogClearSub: 'ล้างบัฟเฟอร์ข้อผิดพลาดในหน่วยความจำ',
            diagLogCleared: 'ล้างบันทึกวินิจฉัยแล้ว',
            bugReport: 'รายงานปัญหา',
            bugReportSub: 'ส่งรายงานผ่าน GitHub QR หรือ Telegram',
            coffee: 'เลี้ยงกาแฟ',
            coffeeSub: 'แสดง QR สนับสนุน Buy Me a Coffee',
            coffeeHint: 'สแกน QR ด้วยมือถือ • กด OK / ย้อนกลับ เพื่อปิด',
            coffeeErr: 'โหลด QR ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตของทีวี',
            memCleanedToast: 'ล้างแคชหน่วยความจำแล้ว',
            checkUpdate: 'ตรวจสอบเวอร์ชันล่าสุด',
            checkUpdateSub: 'ตรวจสอบรุ่นล่าสุดบน GitHub arifstia/youtube-mod-rust',
            updateChecking: 'กำลังตรวจสอบอัปเดต...',
            updateAvail: 'มีอัปเดต: v{ver} (ติดตั้งอยู่ v{cur})',
            updateLatest: 'เป็นเวอร์ชันล่าสุดแล้ว (v{cur})',
            updateFail: 'ตรวจสอบอัปเดตไม่สำเร็จ',
            shortsShow: 'แสดง Shorts',
            shortsShowSub: 'โหลดแอปใหม่โดยอัตโนมัติเมื่อเปลี่ยน',
            shortsAdBlock: 'บล็อกโฆษณา Shorts',
            shortsAdBlockSub: 'ข้ามโฆษณาผู้สนับสนุนใน Shorts อัตโนมัติ',
            shortsShownToast: 'เปิด Shorts — กำลังโหลดใหม่...',
            shortsHiddenToast: 'ซ่อน Shorts — กำลังโหลดใหม่...',
            shortsAdSkipped: 'ข้ามโฆษณา Shorts แล้ว',
            hint: 'ลูกศร: เลือกแท็บ/ตัวเลือก  •  OK: เปิด/เปลี่ยน  •  ย้อนกลับ: กลับ',
            hintBack: 'OK: เปลี่ยน  ·  ย้อนกลับ: เมนูหลัก',
            adBlock: 'บล็อกโฆษณา',
            adBlockSub: 'ข้ามโฆษณาวิดีโอและแบนเนอร์',
            sponsor: 'ข้ามช่วงผู้สนับสนุน',
            sbSub: 'ข้ามการโปรโมตภายในวิดีโอ',
            categories: 'หมวดหมู่',
            catSub: 'หมวดหมู่ที่เปิด',
            segmentsNow: 'ช่วงที่เปิด',
            category: 'หมวดหมู่: ',
            back: 'กลับ',
            clock: 'นาฬิกาดิจิทัล',
            clockSub: 'นาฬิกาที่มุมขวาบน',
            karaoke: 'โหมดคาราโอเกะ',
            karaokeSub: 'แสดงเนื้อเพลงซิงก์',
            sync: 'ซิงก์เนื้อเพลง',
            syncSub: 'เลื่อนเนื้อเพลงคาราโอเกะ (ต่อวิดีโอ)',
            seconds: 'วิ',
            mic: 'ไมโครโฟน',
            micSub: 'เสียงไมโครโฟนออกลำโพงทีวี',
            micVol: 'ระดับไมโครโฟน',
            micVolSub: 'ระดับเสียงไมโครโฟน',
            micEcho: 'เอคโคไมโครโฟน',
            micEchoSub: 'เพิ่มเอฟเฟกต์เอคโคบาง ๆ ให้ไมโครโฟน',
            vocal: 'ตัดเสียงร้อง',
            vocalSub: 'ลบเสียงร้องกลางเพลง',
            vocalStr: 'ความแรงเสียงร้อง',
            vocalStrSub: 'ระดับการลดเสียงร้องกลาง',
            vocalMode: 'โหมดตัดเสียงร้อง',
            vocalModeSub: 'สมดุล / รุนแรง / ทั้งหมด (L-R)',
            vocalModeBalanced: 'สมดุล',
            vocalModeAggressive: 'รุนแรง',
            vocalModeTotal: 'ทั้งหมด',
            lrcRetry: 'โหลดเนื้อเพลงใหม่ (1)',
            lrcRetrySub: 'ค้นหาเนื้อเพลงของวิดีโอปัจจุบันใหม่ · ปุ่มลัด 1',
            lrcSize: 'ขนาดเนื้อเพลง',
            lrcSizeSub: 'ขนาดตัวอักษรเนื้อเพลงคาราโอเกะ',
            sizeSmall: 'เล็ก',
            sizeMedium: 'กลาง',
            sizeLarge: 'ใหญ่',
            dim: 'หรี่หน้าจอ',
            dimSub: 'ทำให้วิดีโอมืดลง (เหมาะกับ OLED)',
            auto: 'อัตโนมัติ',
            quality: 'คุณภาพวิดีโอ',
            qualitySub: 'ล็อกความละเอียดสตรีม',
            subtitles: 'ซับไตเติล',
            subsSub: 'ข้อความซับไตเติลวิดีโอ',
            subsUnavailable: 'วิดีโอนี้ไม่มีซับไตเติล',
            autoplay: 'เล่นต่อไปอัตโนมัติ',
            autoplaySub: 'เล่นวิดีโอถัดไปโดยอัตโนมัติ',
            speed: 'ความเร็วเล่น',
            speedSub: 'ความเร็วการเล่นวิดีโอ',
            sleep: 'ตัวจับเวลานอน',
            sleepSub: 'หยุดชั่วคราวอัตโนมัติหลังเวลาที่กำหนด',
            language: 'ภาษา',
            thumbQuality: 'คุณภาพภาพย่อ',
            thumbQualitySub: 'ความละเอียดภาพย่อวิดีโอ',
            langSub: 'ภาษาของเมนูตั้งค่า',
            reset: 'รีเซ็ตการตั้งค่า',
            resetSub: 'ล้างการตั้งค่า Mod ทั้งหมด',
            resetConfirm: 'กด OK อีกครั้งภายใน 5 วินาทีเพื่อรีเซ็ตทั้งหมด',
            close: 'ปิด',
            closeSub: 'ปิดเมนูและกลับไปที่วิดีโอ',
            openShorts: 'เปิด Shorts (ทดสอบ)',
            openShortsSub: 'ไปที่ #/shorts โดยตรง',
            shortsDiag: 'ข้อมูลวินิจฉัย',
            shortsOpening: 'กำลังเปิด #/shorts...',
            shortsFailed: 'เปิด #/shorts ไม่สำเร็จ',
            on: 'เปิด',
            off: 'ปิด',
            segments: 'ช่วง',
            minutes: 'นาที',
            resetDone: 'รีเซ็ตการตั้งค่าแล้ว',
            sleepDone: 'ตัวจับเวลานอน: หยุดวิดีโอ',
            modSummary: 'เปิดเมนูตั้งค่า YouTube Mod',
            toastSbSegs: 'SponsorBlock: {n} ช่วง',
            toastSbSkip: 'ข้าม {cat} ({sec} วิ) · Rewind: ยกเลิก',
            toastSbOn: 'SponsorBlock: เปิด',
            toastSbOff: 'SponsorBlock: ปิด',
            toastSbUndo: 'ยกเลิกการข้าม {cat}',
            toastReload: 'กำลังโหลดใหม่...',
            toastClockOn: 'นาฬิกา: เปิด',
            toastClockOff: 'นาฬิกา: ปิด',
            toastLrcReload: 'กำลังโหลดเนื้อเพลงใหม่...',
            toastLrcSearching: 'กำลังค้นหาเนื้อเพลง...',
            toastLrcNotFound: 'ไม่พบเนื้อเพลง',
            toastLrcNoTitle: 'ยังอ่านชื่อวิดีโอไม่ได้',
            toastLrcFail: 'โหลดเนื้อเพลงไม่สำเร็จ',
            toastLrcRetry: ' (กำลังลองใหม่...)',
            toastMicUnavail: 'ไม่สามารถใช้ไมโครโฟนได้',
            toastMicFail: 'ไมโครโฟนล้มเหลว: ',
            toastVocalNoCtx: 'ตัดเสียงร้องล้มเหลว: ไม่มี AudioContext',
            toastVocalCors: 'ตัดเสียงร้องล้มเหลวในวิดีโอนี้ (CORS/สตรีม)',
            bufferBoost: 'บัฟเฟอร์เชิงรุก',
            bufferBoostSub: 'ขอให้วิดีโอโหลดล่วงหน้ามากขึ้น (preload auto)',
            remoteSeek: 'ระยะกระโดด CH+/RED',
            remoteSeekSub: 'CH+/CH- หรือ RED กระโดดตามจำนวนนี้',
            volBoost: 'เร่งเสียง (Booster)',
            volBoostSub: 'ขยายเสียงวิดีโอเบาๆ ผ่าน Web Audio (100% / 125% / 150% / 200%)',
            hideEnds: 'ซ่อนหน้าจอท้าย',
            hideEndsSub: 'ลบการ์ดแนะนำตอนท้ายวิดีโอ',
            hideComments: 'ซ่อนความคิดเห็น',
            hideCommentsSub: 'ลบแผงความคิดเห็นและจุดเข้า',
            pillarbox: 'วิดีโอมีขอบดำ (pillarbox)',
            pillarboxSub: 'คงอัตราส่วนเดิมพร้อมขอบดำ (ไม่ครอป)',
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

    var LANG_LIST = ['id', 'en', 'ms', 'es', 'ja', 'ar', 'vi', 'th'];
    var LANG_LABELS = { id: 'Indonesia', en: 'English', ms: 'Melayu', es: 'Espa\u00f1ol', ja: '\u65e5\u672c\u8a9e', ar: '\u0627\u0644\u0639\u0631\u0628\u064a\u0629', vi: 'Ti\u1ebfng Vi\u1ec7t', th: '\u0e20\u0e32\u0e29\u0e32\u0e44\u0e17\u0e22' };
    function detectTizenVersion() {
        try {
            if (window.tizen && window.tizen.systeminfo && typeof window.tizen.systeminfo.getCapability === 'function') {
                var pv = window.tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version');
                var pm = /(\d+(?:\.\d+)?)/.exec(String(pv || ''));
                if (pm) return parseFloat(pm[1]);
            }
        } catch (_) {}
        try {
            var ua = String((navigator && navigator.userAgent) || '');
            var um = /Tizen\s*(\d+(?:\.\d+)?)/i.exec(ua);
            if (um) return parseFloat(um[1]);
        } catch (_) {}
        return 0;
    }
    var __ytmodTizenVer = detectTizenVersion();
    (function firstInstallBootstrap() {
        if (storageGet('ytmod_boot_init') === '1') return;
        if (!storageGet(LANG_KEY)) {
            storageSet(LANG_KEY, 'en');
        }
        if (__ytmodTizenVer > 0 && __ytmodTizenVer < 7) {
            storageSet('ytmod_perf_mode', 'eco');
            storageSet('ytmod_fade_fx', '0');
            storageSet('ytmod_menu_bg', 'opaque');
            storageSet('ytmod_mem_clean', '1');
            window.__ytmodPerfEco = true;
            setTimeout(function () {
                try { toast('Tizen ' + __ytmodTizenVer + ' detected: Light Mode enabled'); } catch (_) {}
            }, 2200);
        }
        storageSet('ytmod_boot_init', '1');
    })();
    function lang() {
        var v = storageGet(LANG_KEY);
        return (v && STR[v]) ? v : 'en';
    }
    function syncLoaderPref(action, value) {
        try {
            if (window.opener && typeof window.opener.postMessage === 'function') {
                window.opener.postMessage({ action: action, value: value }, '*');
            }
        } catch (_) {}
    }
    function cycleLang(dir) {
        var cur = lang();
        var idx = LANG_LIST.indexOf(cur);
        if (idx < 0) idx = 0;
        var step = (typeof dir === 'number' && dir < 0) ? -1 : 1;
        idx = (idx + step + LANG_LIST.length) % LANG_LIST.length;
        storageSet(LANG_KEY, LANG_LIST[idx]);
        syncLoaderPref('setLang', LANG_LIST[idx]);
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
    /* Batched player calls: several settings (quality, autonav, captions)
     * used to fire their own playerCall on separate 3s/5s timers, each one
     * paying the DOM lookup + JS bridge round trip. A single reconcile tick
     * collects the wanted state and runs the calls in one pass, and each
     * call remembers the value it last wrote so a tick with nothing changed
     * is free. */
    var _playerCallLast = {};
    function playerCall(name, args, dedupeSig) {
        var p = playerEl();
        if (!p || typeof p[name] !== 'function') return undefined;
        var sig = dedupeSig !== undefined ? name + '|' + dedupeSig : undefined;
        if (sig !== undefined && _playerCallLast[name] === sig) return undefined;
        try {
            var r = p[name].apply(p, args || []);
            if (sig !== undefined) _playerCallLast[name] = sig;
            return r;
        } catch (_) {
            return undefined;
        }
    }
    function playerCallReset(name) {
        if (name === undefined) { _playerCallLast = {}; return; }
        delete _playerCallLast[name];
    }
    function currentQuality() {
        var q = storageGet(QUALITY_KEY);
        return QUALITIES.indexOf(q) >= 0 ? q : 'auto';
    }
    function qualityLabel(q) {
        if (q === 'auto') return t('auto');
        if (q === 'hd2160') return '4K (2160p)';
        if (q === 'hd1440') return '1440p';
        return q === 'hd1080' ? '1080p' : '720p';
    }
    function pickBestQuality(target, levels) {
        if (!levels || !levels.length) return target;
        if (levels.indexOf(target) >= 0) return target;
        var tRank = QUALITY_RANK[target] !== undefined ? QUALITY_RANK[target] : 3;
        var best = '';
        var bestRank = -99;
        for (var i = 0; i < levels.length; i++) {
            var lv = levels[i];
            var r = QUALITY_RANK[lv];
            if (r !== undefined && r <= tRank && r > bestRank) {
                bestRank = r;
                best = lv;
            }
        }
        return best || target;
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
            playerCallReset('setPlaybackQualityRange');
            playerCallReset('setPlaybackQuality');
            if (force) {
                playerCall('setPlaybackQualityRange', ['default', 'default']);
                playerCall('setPlaybackQuality', ['default']);
            }
            return;
        }
        var levels = [];
        try { levels = p.getAvailableQualityLevels ? p.getAvailableQualityLevels() : []; } catch (_) {}
        var target = pickBestQuality(q, levels);
        var key = (videoIdFromHash() || '') + ':' + target;
        var cur = '';
        try { cur = p.getPlaybackQuality ? p.getPlaybackQuality() : ''; } catch (_) {}
        var curRank = QUALITY_RANK[cur];
        var tgtRank = QUALITY_RANK[target];
        var driftedDown = cur && curRank !== undefined && tgtRank !== undefined && curRank < tgtRank;
        if (!force && lastQualityKey === key && !driftedDown) return;
        if (cur === target) {
            lastQualityKey = key;
            return;
        }
        if (Date.now() < qualityBusyUntil && !force) return;
        playerCall('setPlaybackQualityRange', [target, target], force ? undefined : target);
        playerCall('setPlaybackQuality', [target], force ? undefined : target);
        lastQualityKey = key;
        qualityBusyUntil = Date.now() + 8000;
        setTimeout(function () {
            var v = document.querySelector('video');
            if (!v || v.videoWidth === 0) playerCall('playVideo');
        }, 4000);
    }
    function uaMode() {
        var m = storageGet(UA_MODE_KEY);
        if (m === 'native' || m === 'samsung' || m === 'cobalt27') return m;
        return 'cobalt';
    }
    function uaModeLabel() {
        var m = uaMode();
        if (m === 'native') return t('uaNative');
        if (m === 'samsung') return t('uaSamsung');
        if (m === 'cobalt27') return t('uaCobalt27');
        return t('uaCobalt');
    }
    function cycleUaMode() {
        var m = uaMode();
        var next = m === 'cobalt' ? 'samsung' : (m === 'samsung' ? 'cobalt27' : (m === 'cobalt27' ? 'native' : 'cobalt'));
        storageSet(UA_MODE_KEY, next);
        syncLoaderPref('setUaMode', next);
        toast(t('uaRestartHint'));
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
        playerCall('setAutonavState', [autonavEnabled() ? 1 : 2], autonavEnabled() ? '1' : '2');
    }
    function cycleAutonav() {
        storageSet(AUTONAV_KEY, autonavEnabled() ? '0' : '1');
        applyAutonav();
    }
    /* One reconcile tick replaces the two separate quality/autonav timers.
     * Both used to run on their own schedule; a single pass writes only the
     * values that actually changed (playerCall dedupe), so an idle tick does
     * no player bridge work. */
    function reconcilePlayer() {
        applyQuality(false);
        applyAutonav();
    }
    __ytmodEvery('playerReconcile', reconcilePlayer, 2500);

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
        // The preload hint has to be re-asserted for each new video element;
        // this tick already runs every second, so it rides along for free.
        var pre = bufferBoostEnabled() ? 'auto' : '';
        if (pre && v.preload !== pre) {
            try { v.preload = pre; } catch (_) {}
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
                if (k && k.indexOf('ytmod_') === 0 && k !== BLOCKED_KEY && k !== PIN_KEY && k !== PIN_WAIT_KEY) keys.push(k);
            }
            for (var j = 0; j < keys.length; j++) localStorage.removeItem(keys[j]);
        } catch (_) {}
        resetStorageCache();
        segments = [];
        requested = {};
        cache = {};
        cacheOrder = [];
        resetKaraokeState(true);
        removeKaraoke();
        stopMic();
        disconnectDspNodes();
        applyVolBoost();
        syncLoaderPref('setUaMode', 'cobalt');
        syncLoaderPref('setLang', 'en');
        applyDim();
        renderAudioOnly();
        miniProgTick();
        window.__ytmodPerfEco = true;
        applyVisualMods();
    try { updateDevInspectOverlay(); } catch (_) {}
        if (subTimer) {
            clearInterval(subTimer);
            subTimer = null;
        }
        lastQualityKey = '';
        qualityBusyUntil = 0;
        playerCallReset();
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

    var APP_VERSION = '2.5.9';
    setTimeout(function () { syncLoaderPref('setUaMode', uaMode()); syncLoaderPref('setLang', lang()); }, 1500);
    var AUDIO_ONLY_KEY = 'ytmod_audio_only';
    var MINI_PROG_KEY = 'ytmod_mini_progress';
    var CLEAN_WATCH_KEY = 'ytmod_clean_watch';
    var THEME_KEY = 'ytmod_menu_theme';
    var THEME_MODES = ['midnight', 'ocean', 'purple', 'crimson', 'emerald'];
    var THEME_RGB = { midnight: '17,24,39', ocean: '8,40,62', purple: '38,18,68', crimson: '48,14,24', emerald: '10,42,34' };
    var THEME_RGB_DARK = { midnight: '12,16,24', ocean: '5,26,42', purple: '24,11,44', crimson: '32,9,16', emerald: '6,28,22' };
    var ACCENT_KEY = 'ytmod_menu_accent';
    var ACCENT_MODES = ['red', 'white', 'blue', 'green', 'amber'];
    var ACCENT_HEX = { red: '#ff2e2e', white: '#f4f4f6', blue: '#3b82f6', green: '#10b981', amber: '#f59e0b' };
    var PLAIN_LRC_SPD_KEY = 'ytmod_plain_lrc_speed';
    var PLAIN_LRC_SPDS = ['slow', 'normal', 'fast'];
    var HIDE_WM_KEY = 'ytmod_hide_watermark';
    var HIDE_SUPER_KEY = 'ytmod_hide_super';
    var PERF_KEY = 'ytmod_perf_mode';
    var AUDIO_ONLY_ID = 'ytmod-audio-only';
    storageSet(AUDIO_ONLY_KEY, '0');
    var MINI_PROG_ID = 'ytmod-mini-prog';
    var SB_CAT_COLORS = {
        sponsor: '#00d400', selfpromo: '#ffff00', interaction: '#cc00ff',
        intro: '#00ffff', outro: '#3b82f6', preview: '#008fd6',
        music_offtopic: '#ff9900', filler: '#7300ff'
    };
    var MENU_BG_KEY = 'ytmod_menu_bg';
    var FADE_KEY = 'ytmod_fade_fx';
    var LITE_ANIM_KEY = 'ytmod_lite_anim';
    var DEV_INSPECT_KEY = 'ytmod_dev_inspect';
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
    function liteAnimEnabled() { return storageGet(LITE_ANIM_KEY) === '1'; }
    function setLiteAnimEnabled(v) { storageSet(LITE_ANIM_KEY, v ? '1' : '0'); applyVisualMods(); }
    function devInspectEnabled() { return storageGet(DEV_INSPECT_KEY) === '1'; }
    function setDevInspectEnabled(v) {
        storageSet(DEV_INSPECT_KEY, v ? '1' : '0');
        updateDevInspectOverlay();
    }
    var __ytmodDevHits = [];
    var __ytmodDevSeen = {};
    var __ytmodDevTimer = null;
    var __ytmodDevRe = /(belanja|shopping|storefront|super thanks|super chat|super_thanks|shopping_bag|local_mall|timely_action_type_|comment)/i;
    function devInspectPush(line) {
        if (!devInspectEnabled()) return;
        if (__ytmodDevSeen[line]) return;
        __ytmodDevSeen[line] = 1;
        __ytmodDevHits.push(line);
        if (__ytmodDevHits.length > 8) __ytmodDevHits.shift();
        renderDevInspectBox();
    }
    function devInspectScan(node, path, depth) {
        if (!devInspectEnabled() || !node || typeof node !== 'object' || depth > 12) return;
        var keys = [];
        try { keys = Object.keys(node); } catch (_) { return; }
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            if (k === 'streamingData' || k === 'formats' || k === 'adaptiveFormats' || k === 'captions' || k === 'storyboards' || k === 'thumbnails' || k === 'trackingParams' || k === 'responseContext' || k === 'microformat') continue;
            var v = node[k];
            if (typeof v === 'string') {
                if (v.length <= 64 && __ytmodDevRe.test(v)) {
                    devInspectPush('J ' + path + '.' + k + '="' + v + '"');
                    if (__ytmodDevHits.length >= 8) return;
                }
            } else if (v && typeof v === 'object') {
                if (Array.isArray(v)) {
                    for (var j = 0; j < v.length && j < 24; j++) {
                        devInspectScan(v[j], path + '.' + k + '[' + j + ']', depth + 1);
                    }
                } else {
                    devInspectScan(v, path + '.' + k, depth + 1);
                }
            }
        }
    }
    function renderDevInspectBox() {
        var id = 'ytmod-dev-inspect';
        var box = document.getElementById(id);
        if (!devInspectEnabled()) {
            if (box && box.parentNode) box.parentNode.removeChild(box);
            return;
        }
        if (!box) {
            box = document.createElement('div');
            box.id = id;
            box.style.cssText = 'position:fixed;top:12px;left:12px;z-index:2147483646;max-width:74vw;background:rgba(0,0,0,0.88);color:#4ade80;font:11.5px/1.35 monospace;padding:8px 10px;border:1px solid #4ade80;border-radius:6px;pointer-events:none;white-space:pre-wrap;word-break:break-all;';
            (document.body || document.documentElement).appendChild(box);
        }
        var active = document.activeElement;
        var aLine = 'FOCUS: -';
        if (active && active.tagName) {
            var lbl = active.getAttribute ? (active.getAttribute('aria-label') || '') : '';
            var cls = String(active.className || '').slice(0, 40);
            var aid = active.id ? ('#' + active.id) : '';
            aLine = 'FOCUS: <' + active.tagName.toLowerCase() + aid + '> aria="' + lbl + '" cls="' + cls + '"';
        }
        var lines = ['[DEV INSPECT v' + APP_VERSION + ']', aLine];
        for (var i = 0; i < __ytmodDevHits.length; i++) lines.push(__ytmodDevHits[i]);
        box.textContent = lines.join('\n');
    }
    function updateDevInspectOverlay() {
        if (devInspectEnabled()) {
            renderDevInspectBox();
            if (!__ytmodDevTimer) {
                __ytmodDevTimer = setInterval(renderDevInspectBox, 1200);
            }
        } else {
            if (__ytmodDevTimer) { clearInterval(__ytmodDevTimer); __ytmodDevTimer = null; }
            var box = document.getElementById('ytmod-dev-inspect');
            if (box && box.parentNode) box.parentNode.removeChild(box);
        }
    }
    function hideShopEnabled() { return storageGet(HIDE_SHOP_KEY) !== '0'; }
    function setHideShopEnabled(v) { storageSet(HIDE_SHOP_KEY, v ? '1' : '0'); applyVisualMods(); }
    /* --- 2.6 features: CSS-only switches + remote seek --- */
    function hideEndsEnabled() { return storageGet(HIDE_ENDS_KEY) === '1'; }
    function setHideEndsEnabled(v) { storageSet(HIDE_ENDS_KEY, v ? '1' : '0'); applyVisualMods(); }
    function hideCommentsEnabled() { return storageGet(HIDE_COMMENTS_KEY) === '1'; }
    function setHideCommentsEnabled(v) { storageSet(HIDE_COMMENTS_KEY, v ? '1' : '0'); applyVisualMods(); }
    function pillarboxEnabled() { return storageGet(PILLARBOX_KEY) === '1'; }
    function setPillarboxEnabled(v) { storageSet(PILLARBOX_KEY, v ? '1' : '0'); applyVisualMods(); }
    function bufferBoostEnabled() { return storageGet(BUFFER_BOOST_KEY) === '1'; }
    function setBufferBoostEnabled(v) { storageSet(BUFFER_BOOST_KEY, v ? '1' : '0'); applyBufferBoost(); }
    function remoteSeekStep() {
        var n = parseInt(storageGet(REMOTE_SEEK_KEY), 10);
        return REMOTE_SEEK_STEPS.indexOf(n) >= 0 ? n : 30;
    }
    function cycleRemoteSeek() {
        var i = REMOTE_SEEK_STEPS.indexOf(remoteSeekStep());
        storageSet(REMOTE_SEEK_KEY, String(REMOTE_SEEK_STEPS[(i + 1) % REMOTE_SEEK_STEPS.length]));
    }
    function remoteSeekLabel() { return remoteSeekStep() + 's'; }
    function seekBy(delta) {
        var v = document.querySelector('video');
        if (!v || !isFinite(v.currentTime)) return;
        var dur = (isFinite(v.duration) && v.duration > 0) ? v.duration : 0;
        var t = v.currentTime + delta;
        if (t < 0) t = 0;
        if (dur && t > dur - 0.5) t = Math.max(0, dur - 0.5);
        try { v.currentTime = t; } catch (_) {}
        toast((delta >= 0 ? '+' : '') + Math.round(delta) + 's');
    }
    function applyBufferBoost() {
        var v = document.querySelector('video');
        if (!v) return;
        /* Preload hint only; the browser decides what it honours. Raising
         * preload to auto on a paused/tiny buffer does actually fetch more
         * ahead on Tizen Cobalt. */
        try { v.preload = bufferBoostEnabled() ? 'auto' : ''; } catch (_) {}
    }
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

    function menuTheme() {
        var v = storageGet(THEME_KEY);
        return THEME_RGB[v] ? v : 'midnight';
    }
    function menuThemeLabel() {
        var th = menuTheme();
        if (th === 'ocean') return t('themeOcean');
        if (th === 'purple') return t('themePurple');
        if (th === 'crimson') return t('themeCrimson');
        if (th === 'emerald') return t('themeEmerald');
        return t('themeMidnight');
    }
    function cycleMenuTheme(dir) {
        var idx = THEME_MODES.indexOf(menuTheme());
        if (idx < 0) idx = 0;
        var step = (typeof dir === 'number' && dir < 0) ? -1 : 1;
        idx = (idx + step + THEME_MODES.length) % THEME_MODES.length;
        storageSet(THEME_KEY, THEME_MODES[idx]);
        applyVisualMods();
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
            var th = menuTheme();
            var thRgb = THEME_RGB[th] || '17,24,39';
            var thDark = THEME_RGB_DARK[th] || '12,16,24';
            if (m === 'glass') {
                css += '#' + MENU_ID + '#' + MENU_ID + ' .m-shell{background:rgba(' + thRgb + ',0.68)!important;-webkit-backdrop-filter:blur(12px)!important;backdrop-filter:blur(12px)!important;}';
            } else if (m === 'solid') {
                css += '#' + MENU_ID + '#' + MENU_ID + ' .m-shell{background:rgba(' + thRgb + ',0.90)!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;}';
            } else {
                css += '#' + MENU_ID + '#' + MENU_ID + ' .m-shell{background:rgba(' + thDark + ',0.96)!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;}';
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
            if (liteAnimEnabled()) {
                css += '#' + MENU_ID + ' .m-shell,#' + MENU_ID + ' .m-shell .mcard,#' + MENU_ID + ' .m-shell .mtab,#' + MENU_ID + ' .m-shell .msw,#' + MENU_ID + ' .m-shell .mknob,#' + MENU_ID + ' .m-shell .m-notch-txt,ytlr-tile-renderer,ytlr-guide-entry-renderer,ytlr-shelf-renderer{-webkit-transition:none!important;transition:none!important;-webkit-animation:none!important;animation:none!important;box-shadow:none!important;}';
                css += '#' + MENU_ID + ' .m-shell{-webkit-backdrop-filter:none!important;backdrop-filter:none!important;}';
                css += '#' + MENU_ID + '#' + MENU_ID + ' .m-shell .m-notch{justify-content:center!important;}';
                css += '#' + MENU_ID + '#' + MENU_ID + ' .m-shell .m-notch-txt{padding-left:0!important;padding-right:0!important;text-align:center!important;-webkit-transform:none!important;transform:none!important;}';
            }
            if (hideShopEnabled()) {
                css += 'ytlr-shopping-overlay-renderer,ytlr-shopping-panel-renderer,ytlr-shopping-product-carousel-renderer,ytlr-shopping-timely-shelf-renderer,ytlr-product-card-renderer,ytlr-product-list-renderer,ytlr-product-tag-renderer,ytlr-merch-shelf-renderer,ytlr-merchandise-shelf-renderer,ytlr-featured-product-banner-renderer,ytlr-in-video-product-renderer,ytlr-paid-content-overlay-renderer,ytlr-ad-qr-code-renderer,ytlr-companion-ad-renderer,ytlr-ad-companion-renderer,ytlr-engagement-panel-section-list-renderer[target-id*="shopping" i],ytlr-engagement-panel-section-list-renderer[target-id*="product" i],ytlr-engagement-panel-section-list-renderer[target-id*="merch" i],ytlr-engagement-panel-section-list-renderer[target-id*="ads" i],[data-type="shopping"],[data-type="product"],[data-testid*="shopping" i],[data-testid*="product" i],[data-testid*="qr-ad" i],[aria-label*="Shopping" i],[aria-label*="Belanja" i],[aria-label*="View products" i],[aria-label*="Lihat produk" i],[aria-label*="Produk" i]{display:none!important;visibility:hidden!important;pointer-events:none!important;}';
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
                css += 'ytlr-live-chat-renderer ytlr-paid-message-renderer,ytlr-button-renderer[data-action-type*="THANKS" i],ytlr-button-renderer[data-action-type*="GIFT" i],ytlr-button-renderer[data-action-type*="PDG" i],[aria-label*="Super Thanks" i],[aria-label*="Super Chat" i],[aria-label*="Send thanks" i],[aria-label*="Kirim thanks" i],[aria-label*="Gift" i],[aria-label*="Hadiah" i],ytlr-super-chat-ticker-renderer{display:none!important;visibility:hidden!important;pointer-events:none!important;}';
            }
            if (hideEndsEnabled()) {
                css += 'ytlr-endscreen-renderer,.ytp-endscreen-content,.ytp-ce-element,.ytp-endscreen-subscribe,.ytlr-autoplay-renderer,ytlr-endscreen-video-wall-renderer{display:none!important;}';
            }
            if (hideCommentsEnabled()) {
                css += 'ytlr-comments-entry-point-header-renderer,ytlr-comment-simplebox-renderer,ytlr-comment-renderer,ytlr-comments-section-renderer,#comments,.ytp-ce-covering-overlay[data-type="comment"],ytlr-engagement-panel-section-list-renderer[target-id*="comment" i],[aria-label="Comments" i],[aria-label="Comment" i],[aria-label="Komentar" i],[aria-label*="Show comments" i],[aria-label*="Tampilkan komentar" i],[aria-label*="Lihat komentar" i]{display:none!important;visibility:hidden!important;pointer-events:none!important;}';
            }
            if (pillarboxEnabled()) {
                css += 'video{object-fit:contain!important;background:#000!important;}';
                css += 'ytlr-player-container,video{max-height:100vh!important;}';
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

    var TAB_SVGS = {
        block: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>',
        play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="10,8 16,12 10,16" fill="currentColor" stroke="none"/></svg>',
        karaoke: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>',
        look: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 9 9c0-.8-.7-1.5-1.5-1.5H17a2 2 0 0 1-2-2V7a4 4 0 0 0-3-4z"/><circle cx="7.5" cy="11.5" r="1" fill="currentColor" stroke="none"/><circle cx="10.5" cy="7.5" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="16.5" r="1" fill="currentColor" stroke="none"/></svg>',
        shorts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="3"/><polygon points="10,9 15,12 10,15" fill="currentColor" stroke="none"/></svg>',
        system: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
        audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>',
        recycle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
        about: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="16" x2="12" y2="12"/><circle cx="12" cy="8.2" r="0.9" fill="currentColor" stroke="none"/></svg>',
        bug: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="12" y1="8" x2="12" y2="12"/><circle cx="12" cy="15" r="0.8" fill="currentColor" stroke="none"/></svg>'
    };
    /* ---------- blokir channel (hybrid v2.5.8: PIN row + cooldown + CH_SKIP + confirm PIN + browse page + DOM sweep + auto-reload + 8 bahasa) ---------- */
    var BLOCKED_KEY = 'ytmod_blocked_channels';
    var chByVideo = {};
    var chLastBrowseCh = null;
    var chLeftVid = '';
    var CH_I18N = {
        id: {
            tab: 'Blokir Channel', blocked: 'Diblokir: ', unblocked: 'Blokir dibuka: ',
            chBlockedNow: 'Channel ini diblokir', tooMany: 'Terlalu banyak salah. Tunggu 5 menit',
            wrongPin: 'PIN salah', pinSaved: 'PIN tersimpan', pinMismatch: 'PIN tidak cocok, ulangi',
            enterPin: 'Masukkan PIN', createPin: 'Buat PIN baru', confirmNewPin: 'Konfirmasi PIN baru',
            digit: 'Angka ', confirmPin: 'Konfirmasi PIN', pinHint: 'Kiri/kanan ubah angka, lalu OK di sini',
            pinConfirmHint: 'Masukkan ulang 4 angka PIN yang sama, lalu OK',
            blockCh: 'Blokir channel', blockedList: 'Daftar channel diblokir', unblock: 'Buka blokir',
            curChSub: 'Channel aktif. OK untuk blokir & reload',
            curBrowseSub: 'Halaman channel aktif. OK untuk blokir & reload',
            noCh: 'Tidak ada channel untuk diblokir',
            noChSub: 'Buka halaman channel (disarankan) atau putar video, lalu buka menu ini',
            okUnblock: 'OK untuk buka blokir & reload', empty: 'Belum ada channel yang diblokir',
            createPinRow: 'Buat PIN 4 angka', changePin: 'Ganti PIN', clearAll: 'Hapus semua blokir',
            clearAllSub: 'Kosongkan daftar channel yang diblokir', cleared: 'Semua blokir dihapus'
        },
        en: {
            tab: 'Block Channel', blocked: 'Blocked: ', unblocked: 'Unblocked: ',
            chBlockedNow: 'This channel is blocked', tooMany: 'Too many attempts. Wait 5 minutes',
            wrongPin: 'Wrong PIN', pinSaved: 'PIN saved', pinMismatch: 'PINs do not match, try again',
            enterPin: 'Enter PIN', createPin: 'Create a PIN', confirmNewPin: 'Confirm new PIN',
            digit: 'Digit ', confirmPin: 'Confirm PIN', pinHint: 'Left/right to change digits, then OK here',
            pinConfirmHint: 'Re-enter the same 4-digit PIN, then OK',
            blockCh: 'Block channel', blockedList: 'Blocked channels', unblock: 'Unblock',
            curChSub: 'Active channel. OK to block & reload',
            curBrowseSub: 'Active channel page. OK to block & reload',
            noCh: 'No channel to block',
            noChSub: 'Open a channel page (recommended) or play a video, then open this menu',
            okUnblock: 'OK to unblock & reload', empty: 'No blocked channels',
            createPinRow: 'Create a 4-digit PIN', changePin: 'Change PIN', clearAll: 'Clear all blocks',
            clearAllSub: 'Remove all blocked channels', cleared: 'All blocks cleared'
        },
        ms: {
            tab: 'Sekat Saluran', blocked: 'Disekat: ', unblocked: 'Sekatan dibuka: ',
            chBlockedNow: 'Saluran ini disekat', tooMany: 'Terlalu banyak cubaan. Tunggu 5 minit',
            wrongPin: 'PIN salah', pinSaved: 'PIN disimpan', pinMismatch: 'PIN tidak sepadan, cuba lagi',
            enterPin: 'Masukkan PIN', createPin: 'Buat PIN baharu', confirmNewPin: 'Sahkan PIN baharu',
            digit: 'Angka ', confirmPin: 'Sahkan PIN', pinHint: 'Kiri/kanan tukar angka, lalu OK di sini',
            pinConfirmHint: 'Masukkan semula 4 angka PIN yang sama, lalu OK',
            blockCh: 'Sekat saluran', blockedList: 'Senarai saluran disekat', unblock: 'Buka sekatan',
            curChSub: 'Saluran aktif. OK untuk sekat & muat semula',
            curBrowseSub: 'Halaman saluran aktif. OK untuk sekat & muat semula',
            noCh: 'Tiada saluran untuk disekat',
            noChSub: 'Buka halaman saluran (disyorkan) atau mainkan video, lalu buka menu ini',
            okUnblock: 'OK untuk buka sekatan & muat semula', empty: 'Tiada saluran yang disekat',
            createPinRow: 'Buat PIN 4 angka', changePin: 'Tukar PIN', clearAll: 'Kosongkan semua sekatan',
            clearAllSub: 'Buang semua saluran disekat', cleared: 'Semua sekatan dikosongkan'
        },
        es: {
            tab: 'Bloquear canal', blocked: 'Bloqueado: ', unblocked: 'Desbloqueado: ',
            chBlockedNow: 'Este canal está bloqueado', tooMany: 'Demasiados intentos. Espera 5 minutos',
            wrongPin: 'PIN incorrecto', pinSaved: 'PIN guardado', pinMismatch: 'Los PIN no coinciden, reintenta',
            enterPin: 'Introducir PIN', createPin: 'Crear PIN nuevo', confirmNewPin: 'Confirmar PIN nuevo',
            digit: 'Dígito ', confirmPin: 'Confirmar PIN', pinHint: 'Izq./der. cambia el número y pulsa OK',
            pinConfirmHint: 'Vuelve a introducir el mismo PIN y pulsa OK',
            blockCh: 'Bloquear canal', blockedList: 'Canales bloqueados', unblock: 'Desbloquear',
            curChSub: 'Canal activo. OK para bloquear y recargar',
            curBrowseSub: 'Página del canal. OK para bloquear y recargar',
            noCh: 'No hay canal para bloquear',
            noChSub: 'Abre la página del canal (recomendado) o reproduce un video',
            okUnblock: 'OK para desbloquear y recargar', empty: 'Sin canales bloqueados',
            createPinRow: 'Crear PIN de 4 dígitos', changePin: 'Cambiar PIN', clearAll: 'Borrar todos',
            clearAllSub: 'Quitar todos los canales bloqueados', cleared: 'Bloqueos borrados'
        },
        ja: {
            tab: 'チャンネルブロック', blocked: 'ブロックしました: ', unblocked: '解除しました: ',
            chBlockedNow: 'このチャンネルはブロック中です', tooMany: '試行回数が多すぎます。5分お待ちください',
            wrongPin: 'PINが違います', pinSaved: 'PINを保存しました', pinMismatch: 'PINが一致しません',
            enterPin: 'PINを入力', createPin: '新しいPINを作成', confirmNewPin: 'PINを再確認',
            digit: '桁 ', confirmPin: 'PINを確定', pinHint: '左右で数字を変更し、ここでOK',
            pinConfirmHint: '同じ4桁のPINを再入力してOK',
            blockCh: 'チャンネルをブロック', blockedList: 'ブロック一覧', unblock: 'ブロック解除',
            curChSub: '現在のチャンネル。OKでブロック＆再読込',
            curBrowseSub: '現在のチャンネルページ。OKでブロック＆再読込',
            noCh: 'ブロック対象なし',
            noChSub: 'チャンネルページ（推奨）か動画を開いてから実行してください',
            okUnblock: 'OKで解除＆再読込', empty: 'ブロック中のチャンネルはありません',
            createPinRow: '4桁のPINを作成', changePin: 'PIN変更', clearAll: 'すべて解除',
            clearAllSub: 'ブロック一覧を空にする', cleared: 'すべて解除しました'
        },
        ar: {
            tab: 'حظر القناة', blocked: 'تم الحظر: ', unblocked: 'تم إلغاء الحظر: ',
            chBlockedNow: 'هذه القناة محظورة', tooMany: 'محاولات كثيرة جداً. انتظر 5 دقائق',
            wrongPin: 'رمز PIN غير صحيح', pinSaved: 'تم حفظ رمز PIN', pinMismatch: 'الرمز غير متطابق، أعد المحاولة',
            enterPin: 'أدخل رمز PIN', createPin: 'إنشاء رمز PIN', confirmNewPin: 'تأكيد رمز PIN',
            digit: 'الرقم ', confirmPin: 'تأكيد PIN', pinHint: 'يمين/يسار لتغيير الرقم ثم OK',
            pinConfirmHint: 'أعد إدخال نفس الرمز المكون من 4 أرقام ثم OK',
            blockCh: 'حظر القناة', blockedList: 'القنوات المحظورة', unblock: 'إلغاء الحظر',
            curChSub: 'القناة الحالية. OK للحظر وإعادة التحميل',
            curBrowseSub: 'صفحة القناة. OK للحظر وإعادة التحميل',
            noCh: 'لا توجد قناة للحظر',
            noChSub: 'افتح صفحة القناة (موصى به) أو شغّل فيديو ثم افتح القائمة',
            okUnblock: 'OK لإلغاء الحظر وإعادة التحميل', empty: 'لا توجد قنوات محظورة',
            createPinRow: 'إنشاء PIN من 4 أرقام', changePin: 'تغيير PIN', clearAll: 'مسح الكل',
            clearAllSub: 'إزالة جميع القنوات المحظورة', cleared: 'تم مسح الكل'
        },
        vi: {
            tab: 'Chặn kênh', blocked: 'Đã chặn: ', unblocked: 'Đã bỏ chặn: ',
            chBlockedNow: 'Kênh này đã bị chặn', tooMany: 'Sai quá nhiều lần. Chờ 5 phút',
            wrongPin: 'Sai mã PIN', pinSaved: 'Đã lưu mã PIN', pinMismatch: 'Mã PIN không khớp, thử lại',
            enterPin: 'Nhập mã PIN', createPin: 'Tạo mã PIN mới', confirmNewPin: 'Xác nhận PIN mới',
            digit: 'Số ', confirmPin: 'Xác nhận PIN', pinHint: 'Trái/phải đổi số rồi nhấn OK',
            pinConfirmHint: 'Nhập lại đúng 4 số PIN rồi nhấn OK',
            blockCh: 'Chặn kênh', blockedList: 'Danh sách kênh bị chặn', unblock: 'Bỏ chặn',
            curChSub: 'Kênh hiện tại. OK để chặn & tải lại',
            curBrowseSub: 'Trang kênh hiện tại. OK để chặn & tải lại',
            noCh: 'Không có kênh để chặn',
            noChSub: 'Mở trang kênh (khuyên dùng) hoặc phát video rồi mở menu này',
            okUnblock: 'OK để bỏ chặn & tải lại', empty: 'Chưa chặn kênh nào',
            createPinRow: 'Tạo PIN 4 số', changePin: 'Đổi PIN', clearAll: 'Xóa tất cả',
            clearAllSub: 'Bỏ chặn toàn bộ kênh', cleared: 'Đã xóa tất cả'
        },
        th: {
            tab: 'บล็อกช่อง', blocked: 'บล็อกแล้ว: ', unblocked: 'ปลดบล็อกแล้ว: ',
            chBlockedNow: 'ช่องนี้ถูกบล็อกอยู่', tooMany: 'ลองผิดหลายครั้ง โปรดรอ 5 นาที',
            wrongPin: 'PIN ไม่ถูกต้อง', pinSaved: 'บันทึก PIN แล้ว', pinMismatch: 'PIN ไม่ตรงกัน ลองอีกครั้ง',
            enterPin: 'ใส่ PIN', createPin: 'สร้าง PIN ใหม่', confirmNewPin: 'ยืนยัน PIN ใหม่',
            digit: 'หลักที่ ', confirmPin: 'ยืนยัน PIN', pinHint: 'ซ้าย/ขวาเปลี่ยนตัวเลข แล้วกด OK ที่นี่',
            pinConfirmHint: 'ใส่ PIN 4 หลักเดิมอีกครั้ง แล้วกด OK',
            blockCh: 'บล็อกช่อง', blockedList: 'รายการช่องที่บล็อก', unblock: 'ปลดบล็อก',
            curChSub: 'ช่องปัจจุบัน กด OK เพื่อบล็อกและโหลดใหม่',
            curBrowseSub: 'หน้าช่องปัจจุบัน กด OK เพื่อบล็อกและโหลดใหม่',
            noCh: 'ไม่มีช่องให้บล็อก',
            noChSub: 'เปิดหน้าช่อง (แนะนำ) หรือเล่นวิดีโอ แล้วเปิดเมนูนี้',
            okUnblock: 'OK เพื่อปลดบล็อกและโหลดใหม่', empty: 'ยังไม่มีช่องที่บล็อก',
            createPinRow: 'สร้าง PIN 4 หลัก', changePin: 'เปลี่ยน PIN', clearAll: 'ล้างทั้งหมด',
            clearAllSub: 'ปลดบล็อกทุกช่องในรายการ', cleared: 'ล้างรายการทั้งหมดแล้ว'
        }
    };
    function chText(key) {
        var c = lang();
        var pack = CH_I18N[c] || CH_I18N.en;
        return pack[key] || CH_I18N.en[key] || key;
    }
    var chCacheRaw = null;
    var chCacheList = [];
    function chBlocked() {
        var raw = storageGet(BLOCKED_KEY) || '[]';
        if (raw !== chCacheRaw) {
            chCacheRaw = raw;
            try { var a = JSON.parse(raw); chCacheList = Array.isArray(a) ? a : []; } catch (_) { chCacheList = []; }
        }
        return chCacheList;
    }
    function chNorm(n) { return String(n || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
    function chMatch(list, c) {
        var cn = c && c.name ? chNorm(c.name) : '';
        var cid = c && c.id ? String(c.id) : '';
        for (var i = 0; i < list.length; i++) {
            var it = list[i];
            if (cid && it.id && it.id === cid) return true;
            if (cn && it.name && chNorm(it.name) === cn) return true;
        }
        return false;
    }
    function chReload() {
        try { playerCallReset('pauseVideo'); } catch (_) {}
        try {
            var p = playerEl();
            if (p && p.pauseVideo) p.pauseVideo();
        } catch (_) {}
        try {
            if (window.opener && window.opener !== window) {
                window.opener.postMessage({ action: 'reload' }, '*');
                return;
            }
        } catch (_) {}
        try {
            if (location.hash && location.hash.indexOf('FEwhat_to_watch') === -1) {
                location.hash = '#/browse?c=FEwhat_to_watch';
            } else {
                location.reload();
            }
        } catch (_) {}
    }
    function chAdd(c) {
        var a = chBlocked().slice();
        if (!chMatch(a, c)) {
            a.push({ name: c.name || c.id, id: c.id || '' });
            storageSet(BLOCKED_KEY, JSON.stringify(a));
        }
        try { chSweepDom(); } catch (_) {}
        toast(chText('blocked') + (c.name || c.id));
        setTimeout(chReload, 450);
    }
    function chRemove(i) {
        var a = chBlocked().slice();
        var gone = a.splice(i, 1)[0];
        storageSet(BLOCKED_KEY, JSON.stringify(a));
        chLeftVid = '';
        try { chSweepDom(); } catch (_) {}
        if (gone) toast(chText('unblocked') + gone.name);
        setTimeout(chReload, 450);
    }
    function chClearAll() {
        storageSet(BLOCKED_KEY, '[]');
        chLeftVid = '';
        try { chSweepDom(); } catch (_) {}
        toast(chText('cleared'));
        setTimeout(chReload, 450);
    }
    function chString(o) {
        if (!o) return '';
        if (o.simpleText) return String(o.simpleText);
        var out = '';
        for (var i = 0; o.runs && i < o.runs.length; i++) out += o.runs[i].text || '';
        return out;
    }
    function chFindId(node, d) {
        if (!node || typeof node !== 'object' || d > 12) return '';
        if (typeof node.browseId === 'string' && node.browseId.indexOf('UC') === 0) return node.browseId;
        for (var k in node) {
            var r = chFindId(node[k], d + 1);
            if (r) return r;
        }
        return '';
    }
    function chOfItem(it, needId) {
        if (!it || typeof it !== 'object') return null;
        var r = it.tileRenderer || it.videoRenderer || it.compactVideoRenderer || it.gridVideoRenderer || it.playlistVideoRenderer || it.richItemRenderer;
        if (r && r.content && r.content.videoRenderer) r = r.content.videoRenderer;
        if (!r) return null;
        var name = chString(r.shortBylineText || r.longBylineText || r.ownerText);
        if (!name) {
            try { name = chString(r.metadata.tileMetadataRenderer.lines[0].lineRenderer.items[0].lineItemRenderer.text); } catch (_) {}
        }
        var id = (needId || !name) ? chFindId(r, 0) : '';
        return (name || id) ? { name: name, id: id } : null;
    }
    var CH_SKIP = { streamingData: 1, trackingParams: 1, frameworkUpdates: 1, responseContext: 1, thumbnail: 1, thumbnails: 1, loggingContext: 1, playerConfig: 1, storyboards: 1, captions: 1 };
    function chWalk(node, d, list, needId) {
        if (!node || typeof node !== 'object' || d > 20) return;
        for (var k in node) {
            var v = node[k];
            if (!v || typeof v !== 'object' || CH_SKIP[k]) continue;
            if (Array.isArray(v)) {
                for (var i = v.length - 1; i >= 0; i--) {
                    var c = chOfItem(v[i], needId);
                    if (!c) chWalk(v[i], d + 1, list, needId);
                    else if (chMatch(list, c)) v.splice(i, 1);
                }
            } else {
                chWalk(v, d + 1, list, needId);
            }
        }
    }
    function chFilter(res) {
        if (!res || typeof res !== 'object') return;
        var vd = res.videoDetails || (res.playerResponse && res.playerResponse.videoDetails);
        if (vd && vd.videoId) chByVideo[vd.videoId] = { name: vd.author || '', id: vd.channelId || '' };
        if (res.header && res.header.c4TabbedHeaderRenderer) {
            var c4 = res.header.c4TabbedHeaderRenderer;
            if (c4.channelId || c4.title) {
                chLastBrowseCh = { name: String(c4.title || ''), id: String(c4.channelId || ''), at: Date.now() };
            }
        }
        var list = chBlocked();
        if (list.length && (res.contents || res.continuationContents || res.onResponseReceivedActions || res.entries || res.items)) {
            chWalk(res, 0, list, list.some(function (e) { return !!e.id; }));
        }
    }
    function chBrowseIdFromHash() {
        try {
            var m = String(location.hash || '').match(/[?&/]c=(UC[A-Za-z0-9_-]{20,})/);
            if (m && m[1]) return m[1];
            m = String(location.hash || '').match(/channel\/(UC[A-Za-z0-9_-]{20,})/);
            if (m && m[1]) return m[1];
        } catch (_) {}
        return '';
    }
    function chCurrent() {
        var vid = videoIdFromHash();
        if (vid) {
            var known = chByVideo[vid];
            var info = currentVideoInfo();
            var name = (known && known.name) || (info.videoId === vid ? info.author : '');
            var id = (known && known.id) || '';
            if (name || id) return { name: name, id: id, vid: vid, fromBrowse: false };
        }
        var bid = chBrowseIdFromHash();
        if (bid) {
            var bName = (chLastBrowseCh && chLastBrowseCh.id === bid) ? chLastBrowseCh.name : '';
            return { name: bName || bid, id: bid, vid: '', fromBrowse: true };
        }
        if (chLastBrowseCh && chLastBrowseCh.id && (Date.now() - chLastBrowseCh.at < 180000) && String(location.hash || '').indexOf('browse') !== -1) {
            return { name: chLastBrowseCh.name || chLastBrowseCh.id, id: chLastBrowseCh.id, vid: '', fromBrowse: true };
        }
        return null;
    }
    function chSweepDom() {
        try {
            var list = chBlocked();
            var nodes = document.querySelectorAll('ytlr-tile-renderer, ytlr-video-renderer, ytlr-guide-entry-renderer, ytlr-compact-video-renderer, ytlr-rich-item-renderer');
            for (var ti = 0; ti < nodes.length && ti < 250; ti++) {
                var tl = nodes[ti];
                if (!list.length) {
                    if (tl.getAttribute('data-ytmod-chblocked') === '1') {
                        tl.classList.remove('ytmod-ch-hidden');
                        tl.style.display = '';
                        tl.removeAttribute('data-ytmod-chblocked');
                    }
                    continue;
                }
                var txt = chNorm(tl.textContent || '');
                if (!txt) continue;
                var hit = false;
                for (var bi = 0; bi < list.length; bi++) {
                    var nm = list[bi].name ? chNorm(list[bi].name) : '';
                    var id = list[bi].id ? String(list[bi].id).toLowerCase() : '';
                    if ((nm && nm.length >= 2 && txt.indexOf(nm) !== -1) || (id && txt.indexOf(id) !== -1)) {
                        hit = true;
                        break;
                    }
                }
                if (hit) {
                    if (tl.getAttribute('data-ytmod-chblocked') !== '1') {
                        tl.classList.add('ytmod-ch-hidden');
                        tl.style.display = 'none';
                        tl.setAttribute('data-ytmod-chblocked', '1');
                    }
                } else if (tl.getAttribute('data-ytmod-chblocked') === '1') {
                    tl.classList.remove('ytmod-ch-hidden');
                    tl.style.display = '';
                    tl.removeAttribute('data-ytmod-chblocked');
                }
            }
        } catch (_) {}
    }
    function chGuard() {
        chSweepDom();
        var list = chBlocked();
        if (!list.length) return;
        var c = chCurrent();
        if (!c || c.fromBrowse) { chLeftVid = ''; return; }
        if (!chMatch(list, c)) return;
        try { playerCallReset('pauseVideo'); } catch (_) {}
        try {
            var p = playerEl();
            if (p && p.pauseVideo) p.pauseVideo();
        } catch (_) {}
        if (chLeftVid !== c.vid && !menuOpen()) {
            chLeftVid = c.vid;
            toast(chText('chBlockedNow'));
            try { location.hash = '#/browse?c=FEwhat_to_watch'; } catch (_) {}
        }
    }
    __ytmodEvery('chBlock', chGuard, 1000);

    var PIN_KEY = 'ytmod_block_pin';
    var PIN_WAIT_KEY = 'ytmod_block_pin_wait';
    var chUnlocked = false; chPinFirst = '';
    var chDigits = [0, 0, 0, 0];
    var chPinFirst = '';
    var chTries = 0;
    var chChanging = false;
    function chAskPin() {
        chDigits = [0, 0, 0, 0];
        chPinFirst = '';
        chOpen('chpin');
    }
    function chSubmitPin() {
        var pin = chDigits.join('');
        var saved = chChanging ? '' : storageGet(PIN_KEY);
        if (menuPage === 'chpinconfirm') {
            if (pin !== chPinFirst) {
                chPinFirst = '';
                chDigits = [0, 0, 0, 0];
                chOpen('chpin');
                toast(chText('pinMismatch'));
                return;
            }
            storageSet(PIN_KEY, pin);
            chPinFirst = '';
            chChanging = false;
            chTries = 0;
            chUnlocked = true;
            toast(chText('pinSaved'));
            menuPage = 'main';
            menuIndex = 0;
            menuScrollY = 0;
            return;
        }
        if (saved) {
            if (Date.now() < (parseInt(storageGet(PIN_WAIT_KEY), 10) || 0)) {
                toast(chText('tooMany'));
                return;
            }
            if (pin !== saved) {
                if (++chTries >= 5) { chTries = 0; storageSet(PIN_WAIT_KEY, String(Date.now() + 300000)); }
                chAskPin();
                toast(chText('wrongPin'));
                return;
            }
            chTries = 0;
            chUnlocked = true;
            menuPage = 'main';
            menuIndex = 0;
            menuScrollY = 0;
        } else {
            chPinFirst = pin;
            chDigits = [0, 0, 0, 0];
            chOpen('chpinconfirm');
        }
    }
    function chPinRows() {
        var rows = chDigits.map(function (n, i) {
            return { kind: 'value', label: chText('digit') + (i + 1), value: String(n), change: function (dir) {
                chDigits[i] = (chDigits[i] + (dir < 0 ? 9 : 1)) % 10;
            } };
        });
        rows.push({
            kind: 'action',
            danger: true,
            label: chText('confirmPin'),
            sub: menuPage === 'chpinconfirm' ? chText('pinConfirmHint') : chText('pinHint'),
            change: chSubmitPin
        });
        return rows;
    }

    function chOpen(page) { menuPage = page; menuFocus = 'content'; menuIndex = 0; menuScrollY = 0; }
    function chTitle() {
        if (menuPage === 'chpinconfirm') return chText('confirmNewPin');
        if (menuPage === 'chpin') return storageGet(PIN_KEY) && !chChanging ? chText('enterPin') : chText('createPin');
        if (menuPage === 'chpick') return chText('blockCh');
        if (menuPage === 'chlist') return chText('blockedList');
        return chText('unblock');
    }
    function chRows() {
        if (menuPage === 'chpin' || menuPage === 'chpinconfirm') return chPinRows();
        var list = chBlocked();
        var rows = [];
        function info(label, sub) { rows.push({ kind: 'info', label: label, sub: sub }); }
        if (menuPage === 'chpick') {
            var cur = chCurrent();
            if (cur && !chMatch(list, cur)) {
                rows.push({
                    kind: 'action',
                    danger: true,
                    label: cur.name || cur.id,
                    sub: cur.fromBrowse ? chText('curBrowseSub') : chText('curChSub'),
                    change: function () { chAdd(cur); }
                });
            }
            if (!rows.length) info(chText('noCh'), chText('noChSub'));
        } else {
            list.forEach(function (c, i) {
                if (menuPage === 'chlist') info(c.name, c.id);
                else rows.push({ kind: 'action', danger: true, label: c.name, sub: chText('okUnblock'), change: function () { chRemove(i); } });
            });
            if (menuPage === 'chunblock' && list.length > 1) {
                rows.push({ kind: 'action', danger: true, label: chText('clearAll'), sub: chText('clearAllSub'), change: chClearAll });
            }
            if (!list.length) info(chText('empty'));
        }
        return rows;
    }
    function chHomeRows() {
        function row(page, label) {
            return { kind: 'submenu', value: '>', label: label, change: function () { chOpen(page); } };
        }
        if (!chUnlocked) {
            return [{ kind: 'submenu', value: '>', label: storageGet(PIN_KEY) ? chText('enterPin') : chText('createPinRow'), change: chAskPin }];
        }
        return [
            row('chpick', chText('blockCh')),
            row('chlist', chText('blockedList') + ' (' + chBlocked().length + ')'),
            row('chunblock', chText('unblock')),
            { kind: 'submenu', value: '>', label: chText('changePin'), change: function () { chChanging = true; chAskPin(); } }
        ];
    }

    /* ---------- tab sidebar (v2.5.9: sembunyikan tab samping YouTube TV per bagian) ---------- */
    var SB_HIDDEN_KEY = 'ytmod_sb_hidden';
    var __ytmodSbRaw = null;
    var __ytmodSbMap = {};
    var SB_TABS = [
        { key: 'music',    ids: ['FEmusic', 'FEmusic_home', 'FEtopics_music'], icons: ['MUSIC', 'MUSIC_FILLED', 'YOUTUBE_MUSIC'] },
        { key: 'movies',   ids: ['FEstorefront', 'FEmovies', 'FEentertainment', 'FEtopics_movies'], icons: ['MOVIES', 'MOVIES_FILLED', 'FILM', 'CLAPPERBOARD'] },
        { key: 'gaming',   ids: ['FEgaming', 'FEtopics_gaming', 'UCOpNcN46UbXVtpKMrmU4Abg'], icons: ['GAMING', 'GAMING_FILLED', 'GAMEPAD'] },
        { key: 'live',     ids: ['FElive', 'FEtopics_live', 'UC4R8DWoMoI7CAwX8_LjQHig'], icons: ['LIVE', 'LIVE_FILLED', 'BROADCAST'] },
        { key: 'news',     ids: ['FEnews', 'FEtopics_news', 'UCYfdidRxbB8Qhf0Nx7ioOYw'], icons: ['NEWS', 'NEWS_FILLED', 'NEWSPAPER'] },
        { key: 'sports',   ids: ['FEsports', 'FEtopics_sports', 'UCEgdi0XIXXZ-qJOFPf4JSKw'], icons: ['SPORTS', 'SPORTS_FILLED', 'TROPHY'] },
        { key: 'podcasts', ids: ['FEpodcasts', 'FEtopics_podcasts'], icons: ['PODCASTS', 'PODCASTS_FILLED', 'PODCAST'] }
    ];
    var SB_PROTECTED_IDS = {
        FEwhat_to_watch: 1, FEsubscriptions: 1, FElibrary: 1,
        FEhistory: 1, FEsettings: 1, FEaccount: 1, FEsearch: 1
    };
    var SB_I18N = {
        id: { music: 'Musik', movies: 'Film & TV', gaming: 'Game', live: 'Live', news: 'Berita', sports: 'Olahraga', podcasts: 'Podcast', sub: 'Tampilkan atau sembunyikan di sidebar TV', reload: 'Muat ulang YouTube untuk menerapkan perubahan sidebar', status: 'Status Shorts', shown: 'Tampil', hidden: 'Disembunyikan', langReg: 'Bahasa / Wilayah', pageHash: 'Alamat halaman', lastLog: 'Log terakhir' },
        en: { music: 'Music', movies: 'Movies', gaming: 'Gaming', live: 'Live', news: 'News', sports: 'Sports', podcasts: 'Podcasts', sub: 'Show or hide in TV sidebar', reload: 'Reload YouTube to apply sidebar changes', status: 'Shorts Status', shown: 'Shown', hidden: 'Hidden', langReg: 'Language / Region', pageHash: 'Page hash', lastLog: 'Last log' },
        ms: { music: 'Muzik', movies: 'Filem', gaming: 'Permainan', live: 'Langsung', news: 'Berita', sports: 'Sukan', podcasts: 'Podcast', sub: 'Papar atau sembunyikan di bar sisi TV', reload: 'Muat semula YouTube untuk terapkan perubahan bar sisi', status: 'Status Shorts', shown: 'Dipapar', hidden: 'Disembunyikan', langReg: 'Bahasa / Wilayah', pageHash: 'Alamat halaman', lastLog: 'Log terakhir' },
        es: { music: 'Música', movies: 'Películas', gaming: 'Videojuegos', live: 'En vivo', news: 'Noticias', sports: 'Deportes', podcasts: 'Pódcasts', sub: 'Mostrar u ocultar en la barra lateral', reload: 'Recarga YouTube para aplicar los cambios', status: 'Estado de Shorts', shown: 'Visible', hidden: 'Oculto', langReg: 'Idioma / Región', pageHash: 'URL', lastLog: 'Último registro' },
        ja: { music: '音楽', movies: '映画', gaming: 'ゲーム', live: 'ライブ', news: 'ニュース', sports: 'スポーツ', podcasts: 'ポッドキャスト', sub: 'サイドバーに表示 / 非表示', reload: '反映するにはYouTubeを再読み込みしてください', status: 'Shorts状態', shown: '表示', hidden: '非表示', langReg: '言語 / 地域', pageHash: 'ページハッシュ', lastLog: '最新ログ' },
        ar: { music: 'الموسيقى', movies: 'الأفلام', gaming: 'الألعاب', live: 'بث مباشر', news: 'الأخبار', sports: 'الرياضة', podcasts: 'البودكاست', sub: 'إظهار أو إخفاء في الشريط الجانبي', reload: 'أعد تحميل YouTube لتطبيق التغييرات', status: 'حالة Shorts', shown: 'ظاهر', hidden: 'مخفي', langReg: 'اللغة / المنطقة', pageHash: 'الصفحة', lastLog: 'آخر سجل' },
        vi: { music: 'Âm nhạc', movies: 'Phim', gaming: 'Trò chơi', live: 'Trực tiếp', news: 'Tin tức', sports: 'Thể thao', podcasts: 'Podcast', sub: 'Hiện hoặc ẩn trên thanh bên TV', reload: 'Tải lại YouTube để áp dụng thay đổi', status: 'Trạng thái Shorts', shown: 'Hiện', hidden: 'Ẩn', langReg: 'Ngôn ngữ / Vùng', pageHash: 'Trang', lastLog: 'Nhật ký cuối' },
        th: { music: 'เพลง', movies: 'ภาพยนตร์', gaming: 'เกม', live: 'สด', news: 'ข่าว', sports: 'กีฬา', podcasts: 'พอดแคสต์', sub: 'แสดงหรือซ่อนในแถบด้านข้าง TV', reload: 'โหลด YouTube ใหม่เพื่อใช้การเปลี่ยนแปลง', status: 'สถานะ Shorts', shown: 'แสดง', hidden: 'ซ่อน', langReg: 'ภาษา / ภูมิภาค', pageHash: 'หน้า', lastLog: 'บันทึกล่าสุด' }
    };
    function sbText(key) {
        var pack = SB_I18N[lang()] || SB_I18N.en;
        return pack[key] || SB_I18N.en[key] || key;
    }
    function sbHiddenMap() {
        var raw = storageGet(SB_HIDDEN_KEY) || '{}';
        if (raw !== __ytmodSbRaw) {
            __ytmodSbRaw = raw;
            try {
                var obj = JSON.parse(raw);
                __ytmodSbMap = (obj && typeof obj === 'object') ? obj : {};
            } catch (_) {
                __ytmodSbMap = {};
            }
        }
        return __ytmodSbMap;
    }
    function sbTabShown(key) {
        return !sbHiddenMap()[key];
    }
    function setSbTabShown(key, show) {
        var map = {};
        var cur = sbHiddenMap();
        for (var k in cur) if (cur[k]) map[k] = 1;
        if (show) delete map[key];
        else map[key] = 1;
        storageSet(SB_HIDDEN_KEY, JSON.stringify(map));
        __ytmodSbRaw = null;
        toast(sbText('reload'));
    }
    function hasAnyHiddenSidebarTab() {
        var m = sbHiddenMap();
        for (var k in m) if (m[k]) return true;
        return false;
    }
    function isHiddenSidebarEntry(it) {
        if (!it || typeof it !== 'object') return false;
        var entry = it.guideEntryRenderer || it.pivotBarItemRenderer;
        if (!entry || typeof entry !== 'object') return false;
        var nav = entry.navigationEndpoint || it.navigationEndpoint;
        var bid = '';
        if (nav && nav.browseEndpoint && nav.browseEndpoint.browseId) {
            bid = String(nav.browseEndpoint.browseId);
        }
        if (bid && SB_PROTECTED_IDS[bid]) return false;
        var icon = '';
        if (entry.icon && entry.icon.iconType) icon = String(entry.icon.iconType).toUpperCase();
        var map = sbHiddenMap();
        for (var ti = 0; ti < SB_TABS.length; ti++) {
            var spec = SB_TABS[ti];
            if (!map[spec.key]) continue;
            if (bid) {
                for (var bi = 0; bi < spec.ids.length; bi++) {
                    if (bid === spec.ids[bi]) return true;
                }
            }
            if (icon) {
                for (var ii = 0; ii < spec.icons.length; ii++) {
                    if (icon === spec.icons[ii]) return true;
                }
            }
        }
        return false;
    }

    function menuTabs() {
        return [
            { id: 'block', icon: TAB_SVGS.block, label: t('tabBlock') },
            { id: 'play', icon: TAB_SVGS.play, label: t('tabPlay') },
            { id: 'karaoke', icon: TAB_SVGS.karaoke, label: t('tabKaraoke') },
            { id: 'look', icon: TAB_SVGS.look, label: t('tabLook') },
            { id: 'audio', icon: TAB_SVGS.audio, label: t('tabAudio') },
            { id: 'shorts', icon: TAB_SVGS.shorts, label: t('tabShorts') },
            { id: 'system', icon: TAB_SVGS.system, label: t('tabSystem') },
            { id: 'recycle', icon: TAB_SVGS.recycle, label: t('tabRecycle') },
            { id: 'about', icon: TAB_SVGS.about, label: t('tabAbout') },
            { id: 'bug', icon: TAB_SVGS.bug, label: t('tabBug') },
            { id: 'chblock', icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>', label: chText('tab') }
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
        if (hideEndsEnabled()) n++;
        if (hideCommentsEnabled()) n++;
        if (pillarboxEnabled()) n++;
        if (bufferBoostEnabled()) n++;
        if (volBoostValue() > 100) n++;
        if (dspActive()) n++;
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
            rows.push({ label: t('hideEnds'), sub: t('hideEndsSub'), on: hideEndsEnabled(), kind: 'toggle', change: function () { setHideEndsEnabled(!hideEndsEnabled()); } });
            rows.push({ label: t('hideComments'), sub: t('hideCommentsSub'), on: hideCommentsEnabled(), kind: 'toggle', change: function () { setHideCommentsEnabled(!hideCommentsEnabled()); } });
        } else if (id === 'play') {
            rows.push({ label: t('quality'), sub: t('qualitySub'), value: qualityLabel(currentQuality()), kind: 'value', change: cycleQuality });
            rows.push({ label: t('subtitles'), sub: t('subsSub'), on: subtitlesOn(), kind: 'toggle', change: function () { toggleSubtitles(); } });
            rows.push({ label: t('autoplay'), sub: t('autoplaySub'), on: autonavEnabled(), kind: 'toggle', change: cycleAutonav });
            rows.push({ label: t('speed'), sub: t('speedSub'), value: currentSpeed() + '\u00d7', kind: 'value', change: cycleSpeed });
            rows.push({ label: t('sleep'), sub: t('sleepSub'), value: sleepLabel(), kind: 'value', change: cycleSleep });
            rows.push({ label: t('audioOnly'), sub: t('audioOnlySub'), on: audioOnlyEnabled(), kind: 'toggle', change: function () { setAudioOnlyEnabled(!audioOnlyEnabled()); } });
            rows.push({ label: t('bufferBoost'), sub: t('bufferBoostSub'), on: bufferBoostEnabled(), kind: 'toggle', change: function () { setBufferBoostEnabled(!bufferBoostEnabled()); } });
            rows.push({ label: t('remoteSeek'), sub: t('remoteSeekSub'), value: remoteSeekLabel(), kind: 'value', change: cycleRemoteSeek });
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
            rows.push({ label: t('cleanWatch'), sub: t('cleanWatchSub'), on: cleanWatchEnabled(), kind: 'toggle', change: function () { setCleanWatchEnabled(!cleanWatchEnabled()); } });
            rows.push({ label: t('miniProg'), sub: t('miniProgSub'), on: miniProgEnabled(), kind: 'toggle', change: function () { setMiniProgEnabled(!miniProgEnabled()); } });
            rows.push({ label: t('pillarbox'), sub: t('pillarboxSub'), on: pillarboxEnabled(), kind: 'toggle', change: function () { setPillarboxEnabled(!pillarboxEnabled()); } });
            rows.push({ label: t('thumbQuality'), sub: t('thumbQualitySub'), value: thumbQualityLabel(thumbQuality()), kind: 'value', change: function (dir) { cycleThumbQuality(dir); reapplyThumbs(); } });
            rows.push({ label: t('language'), sub: t('langSub'), value: LANG_LABELS[lang()] || 'Indonesia', kind: 'value', change: cycleLang });
            rows.push({ label: t('menuTheme'), sub: t('menuThemeSub'), value: menuThemeLabel(), kind: 'value', change: cycleMenuTheme });
            rows.push({ label: t('menuBg'), sub: t('menuBgSub'), value: menuBgLabel(), kind: 'value', change: cycleMenuBg });
            rows.push({ label: t('menuTextSize'), sub: t('menuTextSizeSub'), value: menuTextSizeLabel(), kind: 'value', change: cycleMenuTextSize });
            rows.push({ label: t('menuAccent'), sub: t('menuAccentSub'), value: menuAccentLabel(), kind: 'value', change: cycleMenuAccent });
            rows.push({ label: t('fadeFx'), sub: t('fadeFxSub'), on: fadeFxEnabled(), kind: 'toggle', change: function () { setFadeFxEnabled(!fadeFxEnabled()); } });
        } else if (id === 'shorts') {
            var sd = shortsDiagInfo();
            rows.push({ label: t('shortsShow'), sub: t('shortsShowSub'), on: shortsEnabled(), kind: 'toggle', change: function () { setShortsEnabled(!shortsEnabled()); } });
            SB_TABS.forEach(function (spec) {
                rows.push({
                    label: sbText(spec.key),
                    sub: sbText('sub'),
                    on: sbTabShown(spec.key),
                    kind: 'toggle',
                    change: function () { setSbTabShown(spec.key, !sbTabShown(spec.key)); }
                });
            });
            rows.push({ label: t('shortsDiag'), sub: (sd.clientName || '-') + ' ' + (sd.clientVersion || ''), value: sd.isShorts ? 'SHORTS' : (sd.isWatch ? 'WATCH' : 'BROWSE'), kind: 'info' });
            rows.push({ label: sbText('status'), value: shortsEnabled() ? sbText('shown') : sbText('hidden'), kind: 'info' });
            rows.push({ label: sbText('langReg'), value: sd.hl + ' / ' + sd.gl, kind: 'info' });
            rows.push({ label: sbText('pageHash'), sub: sd.hash || '-', kind: 'info' });
            rows.push({ label: sbText('lastLog'), sub: __ytmodLogs.length ? __ytmodLogs[__ytmodLogs.length - 1] : '-', kind: 'info' });
        } else if (id === 'system') {
            rows.push({ label: t('perfMode'), sub: t('perfModeSub'), value: perfModeLabel(), kind: 'value', change: cyclePerfMode });
            rows.push({ label: t('liteAnim'), sub: t('liteAnimSub'), on: liteAnimEnabled(), kind: 'toggle', change: function () { setLiteAnimEnabled(!liteAnimEnabled()); } });
            rows.push({ label: t('devInspect'), sub: t('devInspectSub'), on: devInspectEnabled(), kind: 'toggle', change: function () { setDevInspectEnabled(!devInspectEnabled()); } });
            rows.push({ label: t('uaMode'), sub: t('uaModeSub'), value: uaModeLabel(), kind: 'value', change: cycleUaMode });
            rows.push({ label: t('memClean'), sub: t('memCleanSub'), on: memCleanEnabled(), kind: 'toggle', change: function () { setMemCleanEnabled(!memCleanEnabled()); } });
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
        } else if (id === 'audio') {
            rows.push({ label: t('dspPreset'), sub: t('dspPresetSub'), value: dspPresetLabel(), kind: 'value', change: cycleDspPreset });
            rows.push({ label: t('volBoost'), sub: t('volBoostSub'), value: volBoostLabel(), kind: 'value', change: cycleVolBoost });
            rows.push({ label: t('dialogBoost'), sub: t('dialogBoostSub'), on: dialogBoostEnabled(), kind: 'toggle', change: function () { setDialogBoost(!dialogBoostEnabled()); } });
            rows.push({ label: t('bassBoost'), sub: t('bassBoostSub'), value: bassBoostLabel(), kind: 'value', change: cycleBassBoost });
            rows.push({ label: t('compMode'), sub: t('compModeSub'), value: compModeLabel(), kind: 'value', change: cycleCompMode });
            rows.push({ label: t('eq60'), sub: t('eq60Sub'), value: eqBandLabel('60'), kind: 'value', change: function (dir) { adjustEqBand('60', dir); } });
            rows.push({ label: t('eq250'), sub: t('eq250Sub'), value: eqBandLabel('250'), kind: 'value', change: function (dir) { adjustEqBand('250', dir); } });
            rows.push({ label: t('eq1k'), sub: t('eq1kSub'), value: eqBandLabel('1k'), kind: 'value', change: function (dir) { adjustEqBand('1k', dir); } });
            rows.push({ label: t('eq4k'), sub: t('eq4kSub'), value: eqBandLabel('4k'), kind: 'value', change: function (dir) { adjustEqBand('4k', dir); } });
            rows.push({ label: t('eq12k'), sub: t('eq12kSub'), value: eqBandLabel('12k'), kind: 'value', change: function (dir) { adjustEqBand('12k', dir); } });
            rows.push({ label: t('dspReset'), sub: t('dspResetSub'), value: '0 dB', kind: 'action', change: function () { applyDspPreset('off'); } });
        } else if (id === 'recycle') {
            rows.push({ label: t('diagLog'), sub: t('diagLogSub'), value: __ytmodLogs.length + ' log', kind: 'action', change: function () { var txt = __ytmodLogs.length ? __ytmodLogs.slice(-3).join(' | ') : t('diagLogEmpty'); toast(txt.slice(0, 180)); } });
            rows.push({ label: t('diagLogClear'), sub: t('diagLogClearSub'), value: 'CLR', kind: 'action', change: function () { __ytmodLogs.length = 0; toast(t('diagLogCleared')); if (menuOpen()) renderMenu(); } });
            rows.push({ label: t('memCleanRun'), sub: t('memCleanRunSub'), value: '\u25b8', kind: 'action', change: function () { runMemoryClean(true); } });
        } else if (id === 'about') {
            var ad = shortsDiagInfo();
            rows.push({ label: t('checkUpdate'), sub: t('checkUpdateSub'), value: 'v' + APP_VERSION, kind: 'action', change: checkForUpdates });
            rows.push({ label: t('changelog'), sub: t('changelogSub'), value: 'OPEN', kind: 'action', change: showChangelog });
            rows.push({ label: t('coffee'), sub: t('coffeeSub'), value: 'QR', kind: 'action', change: function () { showBmcQr(); } });
            rows.push({ label: 'YouTube Mod Rust', sub: 'GRATIS • Dilarang diperjualbelikan • github.com/arifstia/youtube-mod-rust', value: 'v' + APP_VERSION, kind: 'info' });
            rows.push({ label: t('uaMode'), sub: uaModeLabel(), value: uaMode(), kind: 'info' });
            rows.push({ label: lang() === 'id' ? 'Klien YouTube' : 'YouTube Client', sub: (ad.clientName || '-') + ' ' + (ad.clientVersion || ''), value: ad.hl + '/' + ad.gl, kind: 'info' });
        } else if (id === 'bug') {
            var bm = bugReportMeta();
            rows.push({ label: lang() === 'id' ? 'Info Sistem' : 'System Info', sub: bm.ytClient + ' · ' + bm.uaMode + ' · Tizen ' + bm.tizen, value: bm.modVersion, kind: 'info' });
            rows.push({ label: 'GitHub Issue (QR)', sub: lang() === 'id' ? 'Scan pakai HP → Submit di GitHub' : 'Scan with phone → Submit on GitHub', value: 'QR', kind: 'action', change: function () { showBugReport('github'); } });
            rows.push({ label: 'Telegram @Bian_Sep (QR)', sub: lang() === 'id' ? 'Scan pakai HP → Kirim langsung via Telegram' : 'Scan with phone → Send via Telegram', value: 'QR', kind: 'action', change: function () { showBugReport('telegram'); } });
            rows.push({ label: t('bugReport'), sub: t('bugReportSub'), value: 'OPEN', kind: 'action', change: function () { showBugReport(); } });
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
        if (menuPage.indexOf('ch') === 0) return chRows();
        if (menuPage === 'main' && menuTabs()[menuTab] && menuTabs()[menuTab].id === 'chblock') return chHomeRows();
        return menuPage === 'categories' ? categoryRows() : tabRows(menuTabs()[menuTab].id);
    }

    /* ---------- menu rendering ---------- */

    var menuHeadEl = null;
    var menuBottomEl = null;
    var menuClockBigEl = null;
    var menuTimeEl = null, menuActiveEl = null, menuSpeedEl = null, menuSpeedValEl = null, menuSpeedBarEl = null;

    var BMC_OVERLAY_ID = 'ytmod-bmc-overlay';
    var BMC_QR_URL = 'https://raw.githubusercontent.com/arifstia/youtube-mod-rust/main/assets/buy-me-a-coffee.jpg';
    var BUG_OVERLAY_ID = 'ytmod-bug-overlay';
    var BUG_REPORT_REPO_URL = 'https://github.com/arifstia/youtube-mod-rust/issues/new';
    // Set your Cloudflare Worker / Google Apps Script URL here to enable direct Telegram reporting (never put bot tokens in tv_user.js).
    var BUG_REPORT_TELEGRAM_URL = 'https://t.me/Bian_Sep';
    var BUG_REPORT_ENDPOINT = '';
    var bugFocusItems = [];
    var bugFocusIdx = 0;
    function bugApplyFocus() {
        for (var i = 0; i < bugFocusItems.length; i++) {
            var el = bugFocusItems[i];
            if (!el) continue;
            if (i === bugFocusIdx) {
                el.style.outline = '3px solid #ffffff';
                el.style.boxShadow = '0 0 0 5px rgba(59,130,246,0.45)';
            } else {
                el.style.outline = 'none';
                el.style.boxShadow = 'none';
            }
        }
        try {
            var cur = bugFocusItems[bugFocusIdx];
            if (cur && cur.tagName === 'BUTTON') cur.focus();
        } catch (_) {}
    }
    function bugMoveFocus(dir) {
        if (!bugFocusItems.length) return;
        if (dir === 'left' || dir === 'up') {
            bugFocusIdx = (bugFocusIdx - 1 + bugFocusItems.length) % bugFocusItems.length;
        } else if (dir === 'right' || dir === 'down') {
            bugFocusIdx = (bugFocusIdx + 1) % bugFocusItems.length;
        }
        var ov = document.getElementById(BUG_OVERLAY_ID);
        if (ov) {
            var q = ov.querySelector('[data-ytmod-qr="1"]');
            if (q && q.style.display !== 'none') {
                q.style.display = 'none';
                q.textContent = '';
            }
            var st = ov.querySelector('[data-ytmod-qr-st="1"]');
            if (st) st.textContent = lang() === 'id' ? 'Tekan OK untuk menampilkan QR.' : 'Press OK to show QR.';
        }
        bugApplyFocus();
    }
    function bugActivateFocus() {
        var cur = bugFocusItems[bugFocusIdx];
        if (!cur) return;
        try { cur.click(); } catch (_) {}
    }
    function bugReportOpen() {
        return !!document.getElementById(BUG_OVERLAY_ID);
    }
    function closeBugReport() {
        bugFocusItems = [];
        var el = document.getElementById(BUG_OVERLAY_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    function bugReportMeta() {
        var sd = shortsDiagInfo();
        var tvVer = 'unknown';
        try {
            var tvv = detectTizenVersion();
            if (tvv && !isNaN(tvv)) tvVer = String(tvv);
        } catch (_) {}
        var logs = (__ytmodLogs && __ytmodLogs.length) ? __ytmodLogs.slice(-3).join(' | ') : '-';
        return {
            modVersion: 'v' + APP_VERSION,
            ytClient: (sd.clientName || '-') + ' ' + (sd.clientVersion || ''),
            uaMode: uaMode() + ' (' + uaModeLabel() + ')',
            tizen: tvVer,
            hlgl: (sd.hl || '-') + '/' + (sd.gl || '-'),
            logs: logs
        };
    }
    var CHANGELOG_OVERLAY_ID = 'ytmod-changelog-overlay';
    function closeChangelog() {
        var el = document.getElementById(CHANGELOG_OVERLAY_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    function changelogOpen() {
        return !!document.getElementById(CHANGELOG_OVERLAY_ID);
    }
    function showChangelog() {
        closeChangelog();
        var isId = lang() === 'id';
        var ov = document.createElement('div');
        ov.id = CHANGELOG_OVERLAY_ID;
        ov.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483647;' +
            'display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.78);' +
            'font-family:SamsungOne,Roboto,Arial,Helvetica,sans-serif;';
        ov.addEventListener('click', function (e) {
            if (e && e.target === ov) closeChangelog();
        });
        var card = document.createElement('div');
        card.setAttribute('dir', lang() === 'ar' ? 'rtl' : 'ltr');
        card.style.cssText = 'display:flex;flex-direction:column;background:rgba(18,22,32,0.97);' +
            'border:1px solid rgba(255,255,255,0.18);border-radius:20px;padding:20px 24px;' +
            'width:520px;max-width:92vw;max-height:84vh;color:#fff;box-sizing:border-box;';
        var head = document.createElement('div');
        head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;';
        var ttl = document.createElement('div');
        ttl.textContent = t('changelog') + ' • v' + APP_VERSION;
        ttl.style.cssText = 'font-size:19px;font-weight:700;';
        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.textContent = (isId ? 'Tutup' : 'Close') + ' (✕)';
        closeBtn.style.cssText = 'background:#334155;color:#fff;border:0;border-radius:10px;padding:7px 14px;font-size:13px;font-weight:600;cursor:pointer;';
        closeBtn.addEventListener('click', closeChangelog);
        head.appendChild(ttl);
        head.appendChild(closeBtn);
        var body = document.createElement('div');
        body.style.cssText = 'overflow-y:auto;max-height:60vh;font-size:13px;line-height:1.5;color:#e2e8f0;padding-right:6px;';
        var entries = isId ? [
            ['v2.5.9', [
                'Tab Shorts diubah menjadi Tab Sidebar (11 tab, 8 bahasa).',
                'Sakelar tampil/sembunyi untuk Musik, Film & TV, Game, Live, Berita, Olahraga, dan Podcast (default tampil).',
                'Tab inti (Search, Home, Library, Subscriptions, Settings) tetap aman.',
                'Filter ringan di layer JSON berdasarkan browseId & iconType tanpa membebani TV.'
            ]],
            ['v2.5.8', [
                'Tab baru Blokir Channel ber-PIN 4 digit ramah remot (konfirmasi ulang PIN baru & jeda 5 menit setelah 5x salah).',
                'Dukung blokir dari halaman channel maupun video yang sedang diputar + auto-reload aman.',
                'Channel terblokir disembunyikan dari Beranda & History (filter JSON CH_SKIP + sapuan CSS ringan).',
                'Sudah dites 1 hari penuh di TV Samsung — stabil & tanpa lag.'
            ]],
            ['v2.5.7', [
                'Preset eksperimen Identitas TV baru: Cobalt 27 (Exp) (Cobalt/27.lts.30.1041523-gold, Starboard/18).',
                'Terjemahan uaCobalt27 lengkap di 8 bahasa.'
            ]],
            ['v2.5.6', [
                'Shorts OFF di Cobalt & Samsung Cobalt 25: hapus gap kosong & rak Shorts di Beranda.',
                'Sembunyikan Belanja / Produk, Super Thanks / Gift & Komentar langsung di level JSON (timelyActionRenderer & identifier.tag).',
                'Animasi ringan (Mode performa) di tab Sistem: matikan transition, animasi & box-shadow berat.',
                'Changelog ringkas langsung di dalam aplikasi (tab Tentang).',
                'Inspek elemen aktif (Debug hijau mini) di tab Sistem untuk bantu lapor bug.'
            ]],
            ['v2.5.5', [
                'Preset identitas Samsung Cobalt 25 & perbaikan UA Native Tizen.',
                'Anti-pause "Masih menonton?" (stripYouThere) & watchdog remote.',
                'Tab Bug Report & Saran dengan QR GitHub & Telegram @Bian_Sep.'
            ]]
        ] : [
            ['v2.5.9', [
                'Renamed Shorts tab to Sidebar Tabs (11 tabs, 8 languages).',
                'Show/hide toggles for Music, Movies, Gaming, Live, News, Sports, and Podcasts (shown by default).',
                'Core tabs (Search, Home, Library, Subscriptions, Settings) stay protected.',
                'Lightweight JSON filtering by browseId & iconType with minimal TV impact.'
            ]],
            ['v2.5.8', [
                'New Block Channel tab with remote-friendly 4-digit PIN (confirm step on setup & 5-min lockout after 5 wrong tries).',
                'Block from either a channel page or playing video with safe auto-reload.',
                'Blocked channels hidden from Home & History (CH_SKIP JSON filter + fast CSS sweep).',
                'Tested for a full day on Samsung TV — stable and lag-free.'
            ]],
            ['v2.5.7', [
                'New experimental TV Identity preset: Cobalt 27 (Exp) (Cobalt/27.lts.30.1041523-gold, Starboard/18).',
                'Complete uaCobalt27 translations across all 8 languages.'
            ]],
            ['v2.5.6', [
                'Shorts OFF on Cobalt & Samsung Cobalt 25: removes sidebar gap & Home Shorts shelf.',
                'Shopping / Products, Super Thanks / Gift & Comments removed directly at JSON layer (timelyActionRenderer & identifier.tag).',
                'Lighter animations (Performance mode) in System tab: disables heavy transitions, animations & box-shadows.',
                'Built-in compact Changelog modal in the About tab.',
                'Active element inspector (mini green debug box) in System tab for contributors.'
            ]],
            ['v2.5.5', [
                'Samsung Cobalt 25 TV identity preset & Native Tizen UA fix.',
                'Anti-idle "Are you still watching?" stripper & remote watchdog.',
                'Bug Report & Ideas tab with GitHub & Telegram @Bian_Sep QR codes.'
            ]]
        ];
        for (var i = 0; i < entries.length; i++) {
            var h = document.createElement('div');
            h.textContent = entries[i][0];
            h.style.cssText = 'font-size:15px;font-weight:700;color:#93c5fd;margin:' + (i ? '12px' : '0') + ' 0 4px;';
            body.appendChild(h);
            var items = entries[i][1];
            for (var j = 0; j < items.length; j++) {
                var li = document.createElement('div');
                li.textContent = '• ' + items[j];
                li.style.cssText = 'margin:2px 0 2px 6px;';
                body.appendChild(li);
            }
        }
        card.appendChild(head);
        card.appendChild(body);
        ov.appendChild(card);
        (document.body || document.documentElement).appendChild(ov);
    }
    function showBugReport() {
        closeBugReport();
        var isId = lang() === 'id';
        var meta = bugReportMeta();
        var ov = document.createElement('div');
        ov.id = BUG_OVERLAY_ID;
        ov.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483647;' +
            'display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.78);' +
            'font-family:SamsungOne,Roboto,Arial,Helvetica,sans-serif;';
        var card = document.createElement('div');
        card.setAttribute('dir', lang() === 'ar' ? 'rtl' : 'ltr');
        card.style.cssText = 'display:flex;flex-direction:column;align-items:center;text-align:center;' +
            'background:rgba(18,22,32,0.97);border:1px solid rgba(255,255,255,0.18);border-radius:22px;' +
            'padding:22px 26px;width:440px;max-width:90vw;max-height:88vh;overflow:auto;color:#fff;' +
            'box-shadow:0 20px 60px rgba(0,0,0,0.6);box-sizing:border-box;';
        var title = document.createElement('div');
        title.textContent = t('bugReport');
        title.style.cssText = 'font-size:21px;font-weight:700;margin-bottom:6px;';
        var info = document.createElement('div');
        info.textContent = meta.modVersion + ' • ' + meta.ytClient + ' • ' + meta.uaMode + ' • Tizen ' + meta.tizen;
        info.style.cssText = 'font-size:12px;color:#93c5fd;margin-bottom:14px;line-height:1.35;';
        var qrBox = document.createElement('div');
        qrBox.setAttribute('data-ytmod-qr', '1');
        qrBox.style.cssText = 'display:none;flex-direction:column;align-items:center;margin:0 0 12px;' +
            'padding:12px;border-radius:14px;background:#fff;color:#111;text-align:center;';
        var statusEl = document.createElement('div');
        statusEl.setAttribute('data-ytmod-qr-st', '1');
        statusEl.textContent = isId ? 'Pilih QR lalu pindai dengan HP.' : 'Choose a QR and scan with your phone.';
        statusEl.style.cssText = 'font-size:12px;color:#cbd5e1;margin-bottom:12px;min-height:16px;';
        var btnRow = document.createElement('div');
        btnRow.style.cssText = 'display:flex;gap:10px;width:100%;justify-content:space-between;';
        function mkBtn(text, bg) {
            var b = document.createElement('button');
            b.type = 'button';
            b.textContent = text;
            b.style.cssText = 'flex:1;padding:11px 12px;border:0;border-radius:12px;' +
                'background:' + bg + ';color:#fff;font-size:14px;font-weight:600;cursor:pointer;';
            return b;
        }
        function renderQr(url, caption, capColor) {
            qrBox.textContent = '';
            qrBox.style.background = '#fff';
            var img = document.createElement('img');
            img.alt = caption;
            img.width = 220;
            img.height = 220;
            img.src = 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=' + encodeURIComponent(url);
            img.onerror = function () {
                qrBox.style.background = 'rgba(255,255,255,0.1)';
                qrBox.style.color = '#fecaca';
                qrBox.textContent = isId ? 'Gagal memuat QR. Periksa internet.' : 'Failed to load QR. Check internet.';
            };
            var cap = document.createElement('div');
            cap.textContent = caption;
            cap.style.cssText = 'font-size:12px;margin-top:8px;color:' + capColor + ';font-weight:600;';
            qrBox.appendChild(img);
            qrBox.appendChild(cap);
            qrBox.style.display = 'flex';
        }
        var btnQr = mkBtn('QR GitHub', '#2563eb');
        var btnTg = mkBtn('Telegram', '#0284c7');
        var btnClose = mkBtn(isId ? 'Tutup' : 'Close', 'rgba(255,255,255,0.16)');
        btnQr.addEventListener('click', function () {
            var issueTitle = '[Bug ' + meta.modVersion + '] ' + (isId ? 'Laporan Bug TV' : 'TV Bug Report');
            var body = '**Mod Version:** ' + meta.modVersion + '\n' +
                '**YouTube Client:** ' + meta.ytClient + '\n' +
                '**TV Identity:** ' + meta.uaMode + '\n' +
                '**Tizen:** ' + meta.tizen + '\n' +
                '**Lang/Region:** ' + meta.hlgl + '\n\n' +
                '**Description:**\n(Describe the issue here)\n\n' +
                '**Last Logs:** `' + meta.logs + '`';
            var ghUrl = BUG_REPORT_REPO_URL + '?title=' + encodeURIComponent(issueTitle) + '&body=' + encodeURIComponent(body);
            renderQr(ghUrl, isId ? 'Scan pakai HP \u2192 Submit di GitHub' : 'Scan with phone \u2192 Submit on GitHub', '#1e293b');
            statusEl.textContent = isId ? 'QR GitHub siap dipindai dengan HP.' : 'GitHub QR ready to scan with your phone.';
        });
        btnTg.addEventListener('click', function () {
            var tgText = 'Bug Report ' + meta.modVersion + '\n' +
                'YouTube: ' + meta.ytClient + '\n' +
                'Identity: ' + meta.uaMode + '\n' +
                'Tizen: ' + meta.tizen + ' (' + meta.hlgl + ')\n' +
                'Issue: ';
            var tgUrl = BUG_REPORT_TELEGRAM_URL + '?text=' + encodeURIComponent(tgText);
            renderQr(tgUrl, isId ? 'Scan pakai HP \u2192 Kirim ke @Bian_Sep' : 'Scan with phone \u2192 Send to @Bian_Sep', '#0369a1');
            statusEl.textContent = isId ? 'QR Telegram siap dipindai (@Bian_Sep).' : 'Telegram QR ready to scan (@Bian_Sep).';
        });
        btnClose.addEventListener('click', function () { closeBugReport(); });
        btnRow.appendChild(btnQr);
        btnRow.appendChild(btnTg);
        btnRow.appendChild(btnClose);
        card.appendChild(title);
        card.appendChild(info);
        card.appendChild(qrBox);
        card.appendChild(statusEl);
        card.appendChild(btnRow);
        card.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); });
        ov.appendChild(card);
        bugFocusItems = [btnQr, btnTg, btnClose];
        bugFocusIdx = 0;
        ov.addEventListener('click', function () { closeBugReport(); });
        (document.body || document.documentElement).appendChild(ov);
        bugApplyFocus();
    }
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
            menuBack();
        });
        main.appendChild(menuCrumbEl);
        menuClockBigEl = document.createElement('div');
        menuClockBigEl.className = 'm-clock-big';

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
        shell.appendChild(menuClockBigEl);
        var el = function (cls, parent, text) {
            var d = document.createElement('div');
            d.className = cls;
            if (text) d.textContent = text;
            parent.appendChild(d);
            return d;
        };
        var clockText = el('m-clock-text', menuClockBigEl);
        menuTimeEl = el('m-time', clockText);
        menuActiveEl = el('m-active', clockText);
        el('m-x', menuClockBigEl, '\u2715').addEventListener('click', function () { closeMenu(); });
        var notch = el('m-notch', shell);
        var notchTxt = document.createElement('span');
        notchTxt.className = 'm-notch-txt';
        notchTxt.textContent = 'by: ar_sep v' + APP_VERSION;
        notch.appendChild(notchTxt);
        shell.insertBefore(notch, shell.firstChild);
        menuSpeedEl = el('m-speed', shell);
        var speedRow = el('m-speed-row', menuSpeedEl);
        el('', speedRow, '\u23e9 Kecepatan');
        menuSpeedValEl = el('', speedRow);
        menuSpeedBarEl = el('m-speed-fill', el('m-speed-bar', menuSpeedEl));
        menuSpeedEl.addEventListener('click', function () { cycleSpeed(1); renderMenu(); });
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
            icoEl.innerHTML = tabs[i].icon || '';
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
                    if (menuTabs()[tabIdx] && menuTabs()[tabIdx].id === 'bug') {
                        showBugReport();
                        return;
                    }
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
            } else if (menuPage.indexOf('ch') === 0) {
                menuCrumbTxtEl.textContent = chTitle();
                menuCrumbEl.style.display = 'flex';
            } else {
                menuCrumbEl.style.display = 'none';
            }
        }
        var isHome = menuFocus === 'side' && menuPage === 'main';
        menuShellEl.className = 'm-shell' + (isHome ? ' is-home' : ' is-app');
        menuTimeEl.textContent = 'YouTube ' + t('titleMod');
        menuActiveEl.textContent = ac + ' ' + t('activeFeatures');
        menuSpeedValEl.textContent = currentSpeed() + '\u00d7';
        menuSpeedBarEl.style.width = Math.max(5, Math.min(100, (parseFloat(currentSpeed()) || 1) * 50)) + '%';
        if (menuPage === 'main' && !isHome) {
            menuCrumbTxtEl.innerHTML = (tabs[menuTab].icon || '') + ' ' + tabs[menuTab].label;
            menuCrumbEl.style.display = 'flex';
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
        chUnlocked = false; chPinFirst = '';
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
        menuFocus = 'side';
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
        chChanging = false;
        chUnlocked = false; chPinFirst = '';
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
            if (delta > 1 || delta < -1) {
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
            if (menuTabs()[menuTab] && menuTabs()[menuTab].id === 'bug') {
                showBugReport();
                return;
            }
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
        if (menuPage.indexOf('ch') === 0) {
            chChanging = false;
            if (menuPage === 'chpinconfirm') { chPinFirst = ''; chDigits = [0, 0, 0, 0]; chOpen('chpin'); renderMenu(); return; }
            menuIndex = menuPage === 'chpick' ? 0 : (menuPage === 'chlist' ? 1 : 2);
            menuPage = 'main';
            menuScrollY = 0;
            renderMenu();
            return;
        }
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
        if (changelogOpen()) {
            if (evt.keyCode === KEY_BACK || evt.keyCode === KEY_ESC || evt.keyCode === KEY_ENTER) {
                closeChangelog();
                consume(evt);
                return;
            }
        }
        if (evt.__ytmodSynthetic) return;
        var code = evt.keyCode;
        if (bmcOpen()) {
            if (code === KEY_ENTER || code === KEY_BACK || code === KEY_ESC || code === KEY_YELLOW) {
                closeBmcQr();
            }
            consume(evt);
            return;
        }
        if (bugReportOpen()) {
            if (code === KEY_BACK || code === KEY_ESC || code === KEY_YELLOW) {
                closeBugReport();
                consume(evt);
                return;
            }
            if (code === KEY_UP) { bugMoveFocus('up'); consume(evt); return; }
            if (code === KEY_DOWN) { bugMoveFocus('down'); consume(evt); return; }
            if (code === KEY_LEFT) { bugMoveFocus('left'); consume(evt); return; }
            if (code === KEY_RIGHT) { bugMoveFocus('right'); consume(evt); return; }
            if (code === KEY_ENTER) { bugActivateFocus(); consume(evt); return; }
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
                if (menuTab >= 3) menuMove(-3);
            } else if (code === KEY_DOWN) {
                if (menuTab + 3 < menuTabs().length) menuMove(3); else if (menuTab < 9 && menuTabs().length > 9) menuMove(menuTabs().length - 1 - menuTab);
            } else if (code === KEY_ENTER) {
                if (menuTabs()[menuTab] && menuTabs()[menuTab].id === 'bug') {
                    showBugReport();
                    return;
                }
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
                obj.statementBannerRenderer || obj.fullWidthSquareImageLayoutRenderer || obj.gridPromotedVideoRenderer ||
                obj.adBreakServiceRenderer || obj.adBreakRenderer || obj.adLayoutRenderer ||
                (obj.engagementPanelSectionListRenderer && obj.engagementPanelSectionListRenderer.targetId === 'engagement-panel-ads')) return true;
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
        function shortsTextVal(v) {
            if (!v) return '';
            if (typeof v === 'string') return v;
            if (typeof v.simpleText === 'string') return v.simpleText;
            if (typeof v.content === 'string') return v.content;
            if (Array.isArray(v.runs) && v.runs[0] && typeof v.runs[0].text === 'string') {
                var out = '';
                for (var ri = 0; ri < v.runs.length; ri++) {
                    if (v.runs[ri] && typeof v.runs[ri].text === 'string') out += v.runs[ri].text;
                }
                return out;
            }
            return '';
        }
        function isShortsLabel(v) {
            var s = shortsTextVal(v).replace(/^\s+|\s+$/g, '').toLowerCase();
            return s === 'shorts';
        }
        function isShortsIcon(ic) {
            if (!ic || typeof ic !== 'object') return false;
            var it = ic.iconType;
            return typeof it === 'string' && it.toUpperCase().indexOf('SHORTS') >= 0;
        }
        function isShortsEndpoint(ep) {
            if (!ep || typeof ep !== 'object') return false;
            if (ep.reelWatchEndpoint || ep.shortsWatchEndpoint) return true;
            var be = ep.browseEndpoint;
            if (be && be.browseId === 'FEshorts') return true;
            var wcm = ep.commandMetadata && ep.commandMetadata.webCommandMetadata;
            if (wcm && typeof wcm.url === 'string' && wcm.url.indexOf('/shorts') === 0) return true;
            return false;
        }
        function isShortsTile(obj) {
            if (!obj || typeof obj !== 'object') return false;
            if (obj.reelItemRenderer || obj.shortsLockupViewModel || obj.reelShelfRenderer || obj.shortsShelfRenderer) return true;
            var tr = obj.tileRenderer;
            if (tr) {
                if (tr.contentType === 'TILE_CONTENT_TYPE_SHORTS') return true;
                if (typeof tr.style === 'string' && tr.style.toUpperCase().indexOf('SHORTS') >= 0) return true;
                if (isShortsEndpoint(tr.onSelectCommand) || isShortsEndpoint(tr.navigationEndpoint)) return true;
            }
            var vr = obj.videoRenderer || obj.gridVideoRenderer;
            if (vr && isShortsEndpoint(vr.navigationEndpoint)) return true;
            return false;
        }
        function isShortsObject(obj) {
            if (!obj || typeof obj !== 'object') return false;
            if (obj.reelShelfRenderer || obj.shortsLockupViewModel || obj.reelItemRenderer || obj.shortsShelfRenderer) return true;
            if (obj.browseId === 'FEshorts' || obj.guideEntryId === 'FEshorts' || obj.pivotIdentifier === 'FEshorts') return true;
            if (obj.contentType === 'TILE_CONTENT_TYPE_SHORTS') return true;
            var pb = obj.pivotBarItemRenderer;
            if (pb) {
                if (pb.pivotIdentifier === 'FEshorts') return true;
                if (isShortsEndpoint(pb.navigationEndpoint) || isShortsEndpoint(pb.onSelectCommand)) return true;
                if (isShortsLabel(pb.title) || isShortsIcon(pb.icon)) return true;
            }
            var ge = obj.guideEntryRenderer || obj.ytlrGuideEntryRenderer;
            if (ge) {
                var eid = ge.guideEntryId || (ge.entryData && ge.entryData.guideEntryData && ge.entryData.guideEntryData.guideEntryId);
                if (eid === 'FEshorts' || ge.pivotIdentifier === 'FEshorts') return true;
                if (isShortsEndpoint(ge.navigationEndpoint) || isShortsEndpoint(ge.onSelectCommand) || isShortsEndpoint(ge.serviceEndpoint)) return true;
                if (isShortsLabel(ge.formattedTitle) || isShortsLabel(ge.title) || isShortsIcon(ge.icon)) return true;
                if (ge.accessibility && ge.accessibility.accessibilityData && isShortsLabel(ge.accessibility.accessibilityData.label)) return true;
            }
            if (isShortsTile(obj)) return true;
            var sr = obj.shelfRenderer;
            if (sr) {
                if (typeof sr.tvhtml5ShelfRendererType === 'string' && sr.tvhtml5ShelfRendererType.toUpperCase().indexOf('SHORTS') >= 0) return true;
                if (isShortsLabel(sr.title) || isShortsIcon(sr.icon) || isShortsEndpoint(sr.endpoint)) return true;
                var shr = sr.headerRenderer && sr.headerRenderer.shelfHeaderRenderer;
                if (shr) {
                    if (isShortsLabel(shr.title) || isShortsIcon(shr.icon)) return true;
                    if (shr.avatarLockup && shr.avatarLockup.avatarLockupRenderer && isShortsLabel(shr.avatarLockup.avatarLockupRenderer.title)) return true;
                }
                var sc = sr.content;
                var sItems = sc && ((sc.horizontalListRenderer && sc.horizontalListRenderer.items) || (sc.gridRenderer && sc.gridRenderer.items) || sc.items);
                if (Array.isArray(sItems) && sItems.length > 0) {
                    var checkN = sItems.length < 3 ? sItems.length : 3;
                    var shortsCnt = 0;
                    for (var si = 0; si < checkN; si++) {
                        if (isShortsTile(sItems[si])) shortsCnt++;
                    }
                    if (shortsCnt === checkN) return true;
                }
            }
            var rsr = obj.richSectionRenderer && obj.richSectionRenderer.content;
            if (rsr && (rsr.reelShelfRenderer || rsr.shortsShelfRenderer || rsr.richShelfRenderer)) {
                if (rsr.reelShelfRenderer || rsr.shortsShelfRenderer) return true;
                if (rsr.richShelfRenderer && (isShortsLabel(rsr.richShelfRenderer.title) || isShortsIcon(rsr.richShelfRenderer.icon))) return true;
            }
            if (obj.isShorts === true) return true;
            return false;
        }
        /* Whitelist pass: after the targeted strip, delete any key that is
         * unambiguously ad plumbing, at any depth. Prefixes are deliberately
         * narrow — `sponsor*` is excluded because SponsorBlock's own segment
         * categories are named that way, and a video's paid-promotion flag is
         * real content, not an ad slot. Arrays/objects only, so scalar flags
         * like `isAd` (handled by isAdObject) are not blanked. */
        function btnTextVal(v) {
            if (!v) return '';
            if (typeof v === 'string') return v;
            if (typeof v.simpleText === 'string') return v.simpleText;
            if (typeof v.content === 'string') return v.content;
            if (typeof v.label === 'string') return v.label;
            if (Array.isArray(v.runs) && v.runs.length) {
                var o = '';
                for (var bi = 0; bi < v.runs.length; bi++) {
                    if (v.runs[bi] && typeof v.runs[bi].text === 'string') o += v.runs[bi].text;
                }
                return o;
            }
            return '';
        }
        function collectBtnMeta(obj) {
            var b = obj.buttonRenderer || obj.toggleButtonRenderer || obj.buttonViewModel ||
                    obj.menuServiceItemRenderer || obj.menuNavigationItemRenderer || obj.ytlrButtonRenderer ||
                    obj.slimMetadataButtonRenderer || obj.slimMetadataToggleButtonRenderer ||
                    (obj.menuFlexibleItemRenderer && obj.menuFlexibleItemRenderer.topLevelButton && (obj.menuFlexibleItemRenderer.topLevelButton.buttonRenderer || obj.menuFlexibleItemRenderer.topLevelButton.toggleButtonRenderer || obj.menuFlexibleItemRenderer.topLevelButton)) ||
                    obj;
            var ic = (b.icon && b.icon.iconType) || (b.defaultIcon && b.defaultIcon.iconType) ||
                     (obj.icon && obj.icon.iconType) || (b.iconName) || (obj.iconName) || '';
            var rawLabels = [
                btnTextVal(b.text),
                btnTextVal(b.label),
                btnTextVal(b.caption),
                btnTextVal(b.title),
                btnTextVal(b.tooltip),
                btnTextVal(b.defaultText),
                btnTextVal(b.defaultTooltip),
                btnTextVal(b.hint && b.hint.hintRenderer && b.hint.hintRenderer.content && b.hint.hintRenderer.content.bubbleHintRenderer && b.hint.hintRenderer.content.bubbleHintRenderer.text),
                btnTextVal(b.accessibilityText),
                btnTextVal(b.a11yText),
                btnTextVal(b.ariaLabel),
                btnTextVal(b.accessibility && b.accessibility.label),
                btnTextVal(b.accessibilityData && b.accessibilityData.accessibilityData && b.accessibilityData.accessibilityData.label),
                btnTextVal(b.accessibilityData && b.accessibilityData.label),
                btnTextVal(obj.accessibilityData && obj.accessibilityData.accessibilityData && obj.accessibilityData.accessibilityData.label),
                btnTextVal(obj.accessibility && obj.accessibility.label),
                btnTextVal(obj.label),
                btnTextVal(obj.tooltip),
                btnTextVal(obj.title),
                btnTextVal(obj.text)
            ];
            var labels = [];
            for (var li = 0; li < rawLabels.length; li++) {
                var lv = String(rawLabels[li] || '').replace(/^\s+|\s+$/g, '').toLowerCase();
                if (lv) labels.push(lv);
            }
            var cmd = b.command || b.navigationEndpoint || b.serviceEndpoint || b.onSelectCommand ||
                      b.defaultServiceEndpoint || b.onTap || obj.command || obj.navigationEndpoint || obj.onSelectCommand || null;
            var pid = '';
            if (cmd && typeof cmd === 'object') {
                var sepe = cmd.showEngagementPanelEndpoint || (cmd.innertubeCommand && cmd.innertubeCommand.showEngagementPanelEndpoint);
                if (sepe) {
                    var sepeId = sepe.panelIdentifier || sepe.identifier;
                    if (sepeId && typeof sepeId === 'object') {
                        pid += ' ' + String(sepeId.tag || '') + ' ' + String(sepeId.surface || '');
                    } else if (sepeId) {
                        pid += ' ' + String(sepeId);
                    }
                }
                if (cmd.shoppingEndpoint || cmd.openShoppingPanelCommand || cmd.showShoppingPanelCommand) pid += ' shopping';
                if (cmd.browseEndpoint && cmd.browseEndpoint.browseId === 'FEstorefront') pid += ' storefront';
                var uep = cmd.commandMetadata && cmd.commandMetadata.webCommandMetadata && cmd.commandMetadata.webCommandMetadata.url;
                if (uep) pid += ' ' + String(uep);
                var ep = cmd.commandExecutorCommand && cmd.commandExecutorCommand.commands;
                if (Array.isArray(ep)) {
                    for (var ci = 0; ci < ep.length; ci++) {
                        var sub = ep[ci] && ep[ci].showEngagementPanelEndpoint;
                        if (sub) {
                            var subId = sub.panelIdentifier || sub.identifier;
                            if (subId && typeof subId === 'object') {
                                pid += ' ' + String(subId.tag || '') + ' ' + String(subId.surface || '');
                            } else if (subId) {
                                pid += ' ' + String(subId);
                            }
                        }
                    }
                }
            }
            var tid = String(b.targetId || obj.targetId || b.actionType || obj.actionType || b.type || obj.type || '').toLowerCase();
            return { icon: String(ic).toUpperCase(), labels: labels, panel: pid.toLowerCase(), target: tid };
        }
        function anyLabelMatches(labels, re) {
            for (var i = 0; i < labels.length; i++) {
                if (re.test(labels[i])) return true;
            }
            return false;
        }
        var SHOP_ICON_RE = /SHOPPING|STOREFRONT|MERCH|PRODUCT_TAG|LOCAL_MALL|SHOP_BAG|SHOPPING_BAG|COMMERCE/;
        var SHOP_PANEL_RE = /shopping|product|merch|storefront|commerce|belanja/;
        var SHOP_LABEL_RE = /^(shopping|belanja|view products?|lihat produk|products?|produk|store|toko|merch)$|\b(view products?|lihat produk|products? in this video|produk di video|shopping bag|tas belanja|belanja produk|belanja di video)\b/i;
        function isShoppingObject(obj) {
            if (!obj || typeof obj !== 'object') return false;
            if (obj.timelyActionRenderer) {
                var taType = String(obj.timelyActionRenderer.type || '').toUpperCase();
                if (taType.indexOf('SHOPPING') >= 0 || taType.indexOf('PRODUCT') >= 0 || taType.indexOf('MERCH') >= 0) return true;
                var taBtns = obj.timelyActionRenderer.actionButtons;
                if (Array.isArray(taBtns)) {
                    for (var tai = 0; tai < taBtns.length; tai++) {
                        if (isShoppingObject(taBtns[tai])) return true;
                    }
                }
            }
            if (obj.tileRenderer && obj.tileRenderer.contentId === 'FEstorefront') return true;
            if (obj.commentRenderer || obj.commentThreadRenderer || obj.videoRenderer || obj.gridVideoRenderer ||
                obj.compactVideoRenderer || obj.playlistVideoRenderer || obj.tileRenderer || obj.shelfRenderer) return false;
            if (obj.shoppingOverlayRenderer || obj.featuredProductBannerRenderer || obj.productListRenderer ||
                obj.merchandiseShelfRenderer || obj.merchShelfRenderer || obj.shoppingTimelyShelfRenderer ||
                obj.shoppingPanelRenderer || obj.shoppingProductCarouselRenderer || obj.inVideoProductRenderer ||
                obj.productCardRenderer || obj.productTagRenderer || obj.adQrCodeRenderer) return true;
            var m = collectBtnMeta(obj);
            if (m.icon && SHOP_ICON_RE.test(m.icon)) return true;
            if (m.panel && SHOP_PANEL_RE.test(m.panel)) return true;
            if (m.target && SHOP_PANEL_RE.test(m.target)) return true;
            if (anyLabelMatches(m.labels, SHOP_LABEL_RE)) return true;
            return false;
        }
        var SUPER_ICON_RE = /SUPER_THANKS|SUPER_CHAT|MONEY_HEART|VOLUNTEER_ACTIVISM|HEART_PLUS|GIFT|THANKS|PDG/;
        var SUPER_PANEL_RE = /super.?thanks|super.?chat|thanks|gift|pdg|live.?chat.?paid|sponsorships.?gift/;
        var SUPER_LABEL_RE = /^(super thanks|super chat|super sticker|thanks|gift|hadiah)$|\b(super thanks|super chat|super sticker|send thanks|kirim thanks|send a gift|kirim hadiah)\b/i;
        function isSuperThanksObject(obj) {
            if (!obj || typeof obj !== 'object') return false;
            if (obj.timelyActionRenderer) {
                var tasType = String(obj.timelyActionRenderer.type || '').toUpperCase();
                if (tasType.indexOf('THANKS') >= 0 || tasType.indexOf('SUPER') >= 0 || tasType.indexOf('GIFT') >= 0 || tasType.indexOf('PDG') >= 0) return true;
                var tasBtns = obj.timelyActionRenderer.actionButtons;
                if (Array.isArray(tasBtns)) {
                    for (var tasi = 0; tasi < tasBtns.length; tasi++) {
                        if (isSuperThanksObject(tasBtns[tasi])) return true;
                    }
                }
            }
            if (obj.commentRenderer || obj.commentThreadRenderer || obj.videoRenderer || obj.gridVideoRenderer ||
                obj.compactVideoRenderer || obj.playlistVideoRenderer || obj.tileRenderer || obj.shelfRenderer) return false;
            if (obj.superThanksRenderer || obj.superChatTickerRenderer || obj.paidMessageRenderer ||
                obj.liveChatPaidMessageRenderer || obj.liveChatPaidStickerRenderer ||
                obj.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer || obj.giftPurchaseRenderer ||
                obj.superThanksButtonRenderer || obj.pdgCommentChipRenderer) return true;
            var m = collectBtnMeta(obj);
            if (m.icon && SUPER_ICON_RE.test(m.icon)) return true;
            if (m.panel && SUPER_PANEL_RE.test(m.panel)) return true;
            if (m.target && SUPER_PANEL_RE.test(m.target)) return true;
            if (anyLabelMatches(m.labels, SUPER_LABEL_RE)) return true;
            return false;
        }
        var CMT_ICON_RE = /COMMENT/;
        var CMT_PANEL_RE = /comment/;
        var CMT_LABEL_RE = /^(comments?|komentar|show comments?|tampilkan komentar|lihat komentar)$/i;
        function isCommentObject(obj) {
            if (!obj || typeof obj !== 'object') return false;
            if (obj.commentsEntryPointHeaderRenderer || obj.commentSimpleboxRenderer ||
                obj.commentsSectionRenderer || obj.commentThreadRenderer || obj.commentRenderer ||
                obj.commentsHeaderRenderer) return true;
            if (obj.timelyActionRenderer) {
                var tacType = String(obj.timelyActionRenderer.type || '').toUpperCase();
                if (tacType.indexOf('COMMENT') >= 0) return true;
                var tacBtns = obj.timelyActionRenderer.actionButtons;
                if (Array.isArray(tacBtns)) {
                    for (var taci = 0; taci < tacBtns.length; taci++) {
                        if (isCommentObject(tacBtns[taci])) return true;
                    }
                }
            }
            if (obj.videoRenderer || obj.gridVideoRenderer || obj.compactVideoRenderer ||
                obj.playlistVideoRenderer || obj.tileRenderer || obj.shelfRenderer) return false;
            var m = collectBtnMeta(obj);
            if (m.icon && CMT_ICON_RE.test(m.icon)) return true;
            if (m.panel && CMT_PANEL_RE.test(m.panel)) return true;
            if (m.target && CMT_PANEL_RE.test(m.target)) return true;
            if (anyLabelMatches(m.labels, CMT_LABEL_RE)) return true;
            return false;
        }
        var AD_KEY_RE = /^(?:adPlacements|adSlots|adSlot|playerAds|playerAdParams|dynamicAdSlots|adBreak|adLayout|adClientParams|adLoggingData|adMetadata|adVideoExtension|adPlacement|promotedSparkles|promotedVideo|compactPromoted|linearAdSequence|mastheadAd|sparkleAd|paidContentOverlay|companionSlots|companionAd|adCompanion)/;
        var SHOP_KEY_RE = /^(?:shoppingOverlay|shoppingPanel|shoppingProduct|shoppingTimely|shoppingCard|featuredProduct|productList|productCard|productCarousel|productTag|merchandiseShelf|merchShelf|merchandiseItem|inVideoProduct|adQrCodeRenderer|shoppingCompanion)/;
        function purgeAdKeys(node, depth) {
            if (!node || typeof node !== 'object' || depth > 12) return;
            var blockAds = adBlockEnabled();
            var hideShop = hideShopEnabled();
            if (!blockAds && !hideShop) return;
            for (var k in node) {
                if (!Object.prototype.hasOwnProperty.call(node, k)) continue;
                var v = node[k];
                if (blockAds && AD_KEY_RE.test(k)) {
                    if (v && typeof v === 'object') { delete node[k]; continue; }
                    if (k === 'playerAds' || k === 'adBreakHeartbeatParams' || k === 'paidContentOverlay') { delete node[k]; continue; }
                }
                if (hideShop && SHOP_KEY_RE.test(k)) {
                    if (v && typeof v === 'object') { delete node[k]; continue; }
                }
                if (v && typeof v === 'object') purgeAdKeys(v, depth + 1);
            }
        }

        var DEEP_SKIP_KEYS = {
            streamingData: 1, formats: 1, adaptiveFormats: 1, playerConfig: 1,
            microformat: 1, storyboards: 1, captions: 1, trackingParams: 1,
            loggingContext: 1, responseContext: 1, frameworkUpdates: 1,
            videoDetails: 1, playabilityStatus: 1, heartbeatParams: 1,
            playbackTracking: 1, attestation: 1, adBreakHeartbeatParams: 1,
            entries: 1, adPlacements: 1, adSlots: 1, dynamicAdSlots: 1,
            playerAdParams: 1, thumbnail: 1, thumbnails: 1
        };
        function stripShopSuperDeep(node, depth, hideShop, hideSuper, hideComments) {
            if (!node || typeof node !== 'object' || depth > 14) return;
            for (var gk in node) {
                if (!Object.prototype.hasOwnProperty.call(node, gk)) continue;
                if (DEEP_SKIP_KEYS[gk]) continue;
                var gv = node[gk];
                if (!gv || typeof gv !== 'object') continue;
                if (Array.isArray(gv)) {
                    var needFilter = false;
                    for (var gi = 0; gi < gv.length; gi++) {
                        var gItem = gv[gi];
                        if (!gItem || typeof gItem !== 'object') continue;
                        if ((hideShop && isShoppingObject(gItem)) || (hideSuper && isSuperThanksObject(gItem)) || (hideComments && isCommentObject(gItem))) {
                            needFilter = true;
                            break;
                        }
                    }
                    if (needFilter) {
                        gv = gv.filter(function (gIt) {
                            if (!gIt || typeof gIt !== 'object') return true;
                            if (hideShop && isShoppingObject(gIt)) return false;
                            if (hideSuper && isSuperThanksObject(gIt)) return false;
                            if (hideComments && isCommentObject(gIt)) return false;
                            return true;
                        });
                        node[gk] = gv;
                    }
                    for (var gj = 0; gj < gv.length && gj < 80; gj++) {
                        if (gv[gj] && typeof gv[gj] === 'object') {
                            stripShopSuperDeep(gv[gj], depth + 1, hideShop, hideSuper, hideComments);
                        }
                    }
                } else {
                    stripShopSuperDeep(gv, depth + 1, hideShop, hideSuper, hideComments);
                }
            }
        }
        function stripShortsAndAds(node, depth) {
            if (!node || typeof node !== 'object' || depth > 10) return;
            var blockAds = adBlockEnabled();
            var hideShorts = !shortsEnabled();
            var hideShop = hideShopEnabled();
            var hideSuper = hideSuperEnabled();
            var hideComments = hideCommentsEnabled();
            var hideSb = hasAnyHiddenSidebarTab();
            if (!blockAds && !hideShorts && !hideShop && !hideSuper && !hideComments && !hideSb) return;
            if (blockAds) {
                /* 2026 ad shapes: besides the four classic keys, YouTube now
                 * sends ad config in playerAdParams/dynamicAdSlots, sometimes
                 * as an array, and on the watch page the whole ad block sits
                 * under playerResponse. Purge every one at every level rather
                 * than only at the top, which is what let ads leak through. */
                if ('adPlacements' in node) node.adPlacements = [];
                if ('adSlots' in node) node.adSlots = [];
                if (node.playerAds) node.playerAds = false;
                if (node.playerAdParams) node.playerAdParams = null;
                if (node.dynamicAdSlots) node.dynamicAdSlots = [];
                if ('adBreakHeartbeatParams' in node) node.adBreakHeartbeatParams = '';
                if (node.paidContentOverlay) node.paidContentOverlay = null;
                if (node.playerResponse && typeof node.playerResponse === 'object') {
                    var pr = node.playerResponse;
                    if ('adPlacements' in pr) pr.adPlacements = [];
                    if ('adSlots' in pr) pr.adSlots = [];
                    if (pr.playerAds) pr.playerAds = false;
                    if (pr.playerAdParams) pr.playerAdParams = null;
                    if (pr.dynamicAdSlots) pr.dynamicAdSlots = [];
                    if ('adBreakHeartbeatParams' in pr) pr.adBreakHeartbeatParams = '';
                    if (pr.paidContentOverlay) pr.paidContentOverlay = null;
                }
                if (Array.isArray(node.entries)) {
                    node.entries = node.entries.filter(function (e) { return !isAdObject(e); });
                }
            }
            if (Array.isArray(node.engagementPanels) && (blockAds || hideShop || hideSuper || hideComments)) {
                node.engagementPanels = node.engagementPanels.filter(function (ep) {
                    var r = ep && ep.engagementPanelSectionListRenderer;
                    var _rawPid = r && (r.panelIdentifier || r.targetId);
                    var pid = (_rawPid && typeof _rawPid === 'object') ? (String(_rawPid.tag || '') + ' ' + String(_rawPid.surface || '')).toLowerCase() : String(_rawPid || '').toLowerCase();
                    if (blockAds && (pid.indexOf('ads') >= 0 || pid.indexOf('companion') >= 0)) return false;
                    if (hideShop && (pid.indexOf('shopping') >= 0 || pid.indexOf('product') >= 0 || pid.indexOf('merch') >= 0 || pid.indexOf('commerce') >= 0)) return false;
                    if (hideSuper && (pid.indexOf('thanks') >= 0 || pid.indexOf('super') >= 0 || pid.indexOf('gift') >= 0 || pid.indexOf('pdg') >= 0)) return false;
                    if (hideComments && pid.indexOf('comment') >= 0) return false;
                    return true;
                });
            }
            if (Array.isArray(node.entries)) {
                try { captureShortsEntries(node.entries); } catch (_) {}
            }
            var arrKeys = ['contents', 'items', 'tabs', 'guideSections', 'guideEntries', 'guideItems', 'pivotBarItems', 'sections', 'tiles', 'buttons', 'topLevelButtons', 'actionButtons', 'flexibleItems', 'primaryControls', 'secondaryControls', 'overflowButtons', 'customActionButtons', 'menuItems', 'actions', 'messages', 'tickerItems', 'continuationItems', 'onResponseReceivedActions', 'onResponseReceivedEndpoints'];
            for (var ak = 0; ak < arrKeys.length; ak++) {
                var arr = node[arrKeys[ak]];
                if (Array.isArray(arr)) {
                    node[arrKeys[ak]] = arr.filter(function (it) {
                        if (blockAds && isAdObject(it)) return false;
                        if (hideShorts && isShortsObject(it)) return false;
                        if (hideShop && isShoppingObject(it)) return false;
                        if (hideSuper && isSuperThanksObject(it)) return false;
                        if (hideComments && isCommentObject(it)) return false;
                        if (hideSb && isHiddenSidebarEntry(it)) return false;
                        return true;
                    });
                    if (depth < 10) {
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
            if (node.guideRenderer) stripShortsAndAds(node.guideRenderer, depth + 1);
            if (node.guideSectionRenderer) stripShortsAndAds(node.guideSectionRenderer, depth + 1);
            if (node.guideCollapsibleSectionEntryRenderer) stripShortsAndAds(node.guideCollapsibleSectionEntryRenderer, depth + 1);
            if (node.pivotBarRenderer) stripShortsAndAds(node.pivotBarRenderer, depth + 1);
            if (node.shelfRenderer && node.shelfRenderer.content) stripShortsAndAds(node.shelfRenderer.content, depth + 1);
            if (node.tabRenderer && node.tabRenderer.content) stripShortsAndAds(node.tabRenderer.content, depth + 1);
            if (node.appendContinuationItemsAction) stripShortsAndAds(node.appendContinuationItemsAction, depth + 1);
            if (node.reloadContinuationItemsCommand) stripShortsAndAds(node.reloadContinuationItemsCommand, depth + 1);
            if (node.playerOverlayRenderer) stripShortsAndAds(node.playerOverlayRenderer, depth + 1);
            if (node.playerControls) stripShortsAndAds(node.playerControls, depth + 1);
            if (node.transportControls) stripShortsAndAds(node.transportControls, depth + 1);
            if (node.tvPlayerControlsRenderer) stripShortsAndAds(node.tvPlayerControlsRenderer, depth + 1);
            if (node.playerControlsOverlayRenderer) stripShortsAndAds(node.playerControlsOverlayRenderer, depth + 1);
            if (node.videoActions) stripShortsAndAds(node.videoActions, depth + 1);
            if (node.menuRenderer) stripShortsAndAds(node.menuRenderer, depth + 1);
            if (node.slimVideoActionBarRenderer) stripShortsAndAds(node.slimVideoActionBarRenderer, depth + 1);
            if (node.engagementPanelSectionListRenderer) stripShortsAndAds(node.engagementPanelSectionListRenderer, depth + 1);
            if (node.overlay && typeof node.overlay === 'object') stripShortsAndAds(node.overlay, depth + 1);
            if (node.browseResponse) stripShortsAndAds(node.browseResponse, depth + 1);
            if (node.response) stripShortsAndAds(node.response, depth + 1);
            if (depth === 0 && (hideShop || hideSuper || hideComments)) {
                stripShopSuperDeep(node, 0, hideShop, hideSuper, hideComments);
            }
        }
        function stripYouThere(node, depth) {
            if (!node || typeof node !== 'object' || depth > 3) return;
            try {
                if (node.youThereData) delete node.youThereData;
                if (node.youThereRenderer) delete node.youThereRenderer;
                if (Array.isArray(node.messages)) {
                    node.messages = node.messages.filter(function (m) {
                        return !(m && (m.youThereRenderer || m.youThereData));
                    });
                }
                if (node.playabilityStatus && node.playabilityStatus.youThere) {
                    delete node.playabilityStatus.youThere;
                }
                if (node.playerResponse) stripYouThere(node.playerResponse, depth + 1);
                if (node.response) stripYouThere(node.response, depth + 1);
                if (Array.isArray(node.onResponseReceivedActions)) {
                    node.onResponseReceivedActions = node.onResponseReceivedActions.filter(function (a) {
                        var pop = a && a.openPopupAction && a.openPopupAction.popup;
                        if (pop && (pop.youThereRenderer || pop.youThereData)) return false;
                        return true;
                    });
                }
            } catch (_) {}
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
            if (devInspectEnabled()) { try { devInspectScan(res, '$', 0); } catch (_) {} }
            try { patchSettings(res); } catch (_) {}
            try { stripYouThere(res, 0); } catch (_) {}
            try { stripShortsAndAds(res, 0); } catch (_) {}
            if (adBlockEnabled() || hideShopEnabled()) { try { purgeAdKeys(res, 0); } catch (_) {} }
            try { chFilter(res); } catch (_) {}
            return res;
        };
        parseWrap.__ytmodSettings = true;
        registerCleaner(function (res) {
            try { chFilter(res); } catch (_) {}
            if (devInspectEnabled()) { try { devInspectScan(res, 'F', 0); } catch (_) {} }
            try { patchSettings(res); } catch (_) {}
            try { stripYouThere(res, 0); } catch (_) {}
            try { stripShortsAndAds(res, 0); } catch (_) {}
            if (adBlockEnabled() || hideShopEnabled()) { try { purgeAdKeys(res, 0); } catch (_) {} }
        });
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

    var _resolveLoopBusy = false;

    function patchResolve() {
        var root = window._yttv;
        if (!root) return;
        for (var key in root) {
            var ent = root[key];
            if (!ent || !ent.instance || typeof ent.instance.resolveCommand !== 'function') continue;
            var cur = ent.instance.resolveCommand;
            if (cur.__ytmodResolve) continue;
            if (resolveTargets.indexOf(ent.instance) < 0) resolveTargets.push(ent.instance);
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
                old[r].removeAttribute('aria-hidden');
                if (old[r].getAttribute('data-ytmod-tabindex') !== null) {
                    var origTi = old[r].getAttribute('data-ytmod-tabindex');
                    old[r].removeAttribute('data-ytmod-tabindex');
                    if (origTi) old[r].setAttribute('tabindex', origTi);
                    else old[r].removeAttribute('tabindex');
                }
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
            var els = document.querySelectorAll('ytlr-guide-entry-renderer[aria-label*="Shorts" i], ytlr-pivot-bar-item-renderer[aria-label*="Shorts" i], [aria-label="Shorts"], [aria-label="shorts"], [data-browse-id="FEshorts"], [pivot-identifier="FEshorts"], [guide-entry-id="FEshorts"]');
            for (var i = 0; i < els.length; i++) {
                var el = els[i];
                if (!el.classList.contains('ytmod-shorts-collapsed')) {
                    el.classList.add('ytmod-shorts-collapsed');
                    if (el.getAttribute('data-ytmod-tabindex') === null) {
                        el.setAttribute('data-ytmod-tabindex', el.getAttribute('tabindex') || '');
                    }
                    el.setAttribute('aria-hidden', 'true');
                    el.setAttribute('tabindex', '-1');
                }
                // Jika parent hanya membungkus item Shorts ini, ikut sembunyikan agar tidak menyisakan ruang kosong
                var p = el.parentElement;
                if (p && p.children && p.children.length === 1 && p.tagName !== 'BODY' && p.tagName !== 'YTLR-GUIDE-SECTION-RENDERER') {
                    if (!p.classList.contains('ytmod-shorts-collapsed')) {
                        p.classList.add('ytmod-shorts-collapsed');
                        p.setAttribute('aria-hidden', 'true');
                        p.setAttribute('tabindex', '-1');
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
            consume(evt);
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
        } else if (!menuOpen() && (evt.keyCode === KEY_CH_UP || evt.keyCode === KEY_CH_DOWN)) {
            if (!once(evt.keyCode)) return;
            seekBy((evt.keyCode === KEY_CH_UP ? 1 : -1) * remoteSeekStep());
            consume(evt);
        } else if (!menuOpen() && evt.keyCode === KEY_RED) {
            if (!once(KEY_RED)) return;
            seekBy(remoteSeekStep());
            consume(evt);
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
