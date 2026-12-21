/*
 * YouTube Mod Rust — TV user script (self-contained, no external dependency).
 *
 * Injected into the YouTube TV document by the Rust loader. Provides:
 *  - SponsorBlock: fetch segments from sponsor.ajay.app and auto-skip them.
 *  - Ad request blocking: drop requests to known ad hosts (fetch + XHR).
 *  - UI cleanup: no black boxes behind watch-overlay titles/metadata, dots,
 *    timestamps and controls (strips YouTube TV's low-end `app-quality-root`
 *    profile plus a few targeted overrides).
 *  - Settings menu on TV: Yellow opens an overlay to toggle SponsorBlock,
 *    each skip category and the clock, navigable with the remote.
 *  - Remote shortcuts: Green = SponsorBlock ON/OFF, Blue = reload the app.
 *
 * Settings live in localStorage:
 *  - ytmod_sb_enabled      '0' disables SponsorBlock (default: enabled)
 *  - ytmod_sb_categories   JSON object overriding category defaults
 *  - ytmod_clock_enabled   '0' hides the clock (default: shown)
 */
(function () {
    'use strict';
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
    var SB_KEY = 'ytmod_sb_enabled';
    var CAT_KEY = 'ytmod_sb_categories';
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
    var KEY_LEFT = 37;
    var KEY_UP = 38;
    var KEY_RIGHT = 39;
    var KEY_DOWN = 40;
    var KEY_ENTER = 13;
    var KEY_ESC = 27;
    var KEY_BACK = 10009;

    // Tizen names the colour keys ColorF0Red / ColorF1Green / ColorF2Yellow /
    // ColorF3Blue. Registering the wrong name fails silently, so try each one
    // independently and keep going if a firmware does not know a key.
    var COLOR_KEYS = ['ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue'];
    for (var ck = 0; ck < COLOR_KEYS.length; ck++) {
        try { tizen.tvinputdevice.registerKey(COLOR_KEYS[ck]); } catch (_) {}
    }

    function storageGet(k) {
        try { return localStorage.getItem(k); } catch (_) { return null; }
    }
    function storageSet(k, v) {
        try { localStorage.setItem(k, String(v)); } catch (_) {}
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
            '.clJQEe{background-color:rgba(255,255,255,.1) !important;}' +
            '.app-quality-root .V7jTHe,.app-quality-root .g6XRz,.app-quality-root ytlr-progress-bar span{background-color:transparent !important;}' +
            '.app-quality-root .h51Ydb .QFqCxd::before,.app-quality-root ytlr-video-metadata-line span::before{background-color:transparent !important;}' +
            '.app-quality-root .UMztjd.CgA6bd:not(.lu66D):not(.A3hNWd):not(.uSQz4c){background-color:transparent !important;}' +
            '.app-quality-root .k0HoAc yt-formatted-string{' +
            'text-shadow:0 1px 3px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.7) !important;}';
        (document.head || document.documentElement).appendChild(st);
    }
    injectStyle();

    // `app-quality-root` is YouTube TV's reduced-effects profile: it swaps the
    // normal text shadows and translucent controls for solid black boxes (title,
    // metadata bullets, timestamps, Deskripsi/next/settings controls). Strip it
    // so YouTube's regular styling is used, and keep stripping it if re-added.
    var aqObserver = null;
    function stripAppQuality() {
        var body = document.body;
        if (body && body.classList && body.classList.contains('app-quality-root')) {
            body.classList.remove('app-quality-root');
        }
    }
    function watchBody() {
        if (aqObserver || !document.body) return;
        aqObserver = new MutationObserver(stripAppQuality);
        aqObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    function initAppQualityFix() {
        stripAppQuality();
        watchBody();
    }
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

    /* ---------- ad request blocking ---------- */

    function hostOf(url) {
        try { return new URL(String(url), location.href).hostname; } catch (_) { return ''; }
    }
    function isAdUrl(url) {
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
            var t = document.createElement('div');
            t.id = TOAST_ID;
            t.textContent = msg;
            t.style.cssText = 'position:fixed;bottom:48px;left:50%;transform:translateX(-50%);' +
                'z-index:2147483647;padding:8px 14px;border-radius:6px;background:rgba(0,0,0,0.8);' +
                'color:#fff;font-family:Arial,sans-serif;font-size:16px;pointer-events:none;';
            (document.body || document.documentElement).appendChild(t);
            setTimeout(function () {
                if (t.parentNode) t.parentNode.removeChild(t);
            }, 2000);
        } catch (_) {}
    }

    /* ---------- SponsorBlock ---------- */

    var currentVideoId = null;
    var segments = [];
    var cache = {};
    var requested = {};
    var lastSkipToast = 0;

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
                    arr.push({
                        start: Number(s.segment[0]),
                        end: Number(s.segment[1]),
                        category: s.category
                    });
                }
            }
            arr.sort(function (a, b) { return a.start - b.start; });
            cache[vid] = arr;
            if (currentVideoId === vid) segments = arr;
            if (arr.length) toast('SponsorBlock: ' + arr.length + ' segmen');
        }).catch(function () {
            delete requested[vid];
        });
    }

    function refreshSb() {
        var vid = videoIdFromHash();
        if (vid !== currentVideoId) currentVideoId = vid;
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
            if (sbEnabled()) loadSegments(vid);
        }
        if (!sbEnabled() || !segments.length) return;
        var v = document.querySelector('video');
        if (!v || !isFinite(v.currentTime)) return;
        var t = v.currentTime;
        for (var i = 0; i < segments.length; i++) {
            var s = segments[i];
            if (t >= s.start - 0.25 && t < s.end - 0.2) {
                v.currentTime = s.end;
                if (Date.now() - lastSkipToast > 1500) {
                    lastSkipToast = Date.now();
                    toast('Lewati ' + s.category + ' (' + Math.round(s.end - s.start) + ' dtk)');
                }
                break;
            }
        }
    }

    setInterval(skipTick, 250);

    /* ---------- settings menu ---------- */

    // Yellow opens a small overlay so everything can be changed from the
    // couch: SponsorBlock master switch, every skip category and the clock.
    // Arrow keys move, Left/Right/OK change, Back closes.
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
        }
    };
    var STR = {
        id: {
            title: 'Pengaturan YouTube Mod',
            hint: 'Atas/Bawah: pilih  \u00b7  Kiri/Kanan/OK: ubah  \u00b7  Kembali: tutup',
            hintBack: 'OK: ubah  \u00b7  Kembali: menu utama',
            sponsor: 'SponsorBlock',
            categories: 'Kategori',
            back: 'Kembali',
            category: 'Kategori: ',
            clock: 'Jam digital',
            quality: 'Kualitas video',
            subtitles: 'Subtitle',
            autoplay: 'Autoplay berikutnya',
            auto: 'Auto',
            speed: 'Kecepatan putar',
            sleep: 'Sleep timer',
            language: 'Bahasa',
            reset: 'Reset pengaturan',
            close: 'Tutup',
            on: 'AKTIF',
            off: 'MATI',
            segments: 'segmen',
            minutes: 'mnt',
            resetDone: 'Pengaturan direset',
            sleepDone: 'Sleep timer: video dijeda'
        },
        en: {
            title: 'YouTube Mod settings',
            hint: 'Up/Down: select  \u00b7  Left/Right/OK: change  \u00b7  Back: close',
            hintBack: 'OK: change  \u00b7  Back: main menu',
            sponsor: 'SponsorBlock',
            categories: 'Categories',
            back: 'Back',
            category: 'Category: ',
            clock: 'Digital clock',
            quality: 'Video quality',
            subtitles: 'Subtitles',
            autoplay: 'Autoplay next',
            auto: 'Auto',
            speed: 'Playback speed',
            sleep: 'Sleep timer',
            language: 'Language',
            reset: 'Reset settings',
            close: 'Close',
            on: 'ON',
            off: 'OFF',
            segments: 'segments',
            minutes: 'min',
            resetDone: 'Settings reset',
            sleepDone: 'Sleep timer: video paused'
        }
    };
    var menuEl = null;
    var menuList = null;
    var menuTitle = null;
    var menuHint = null;
    var menuIndex = 0;
    var menuPage = 'main';
    var menuGuardUntil = 0;

    function lang() {
        return storageGet(LANG_KEY) === 'en' ? 'en' : 'id';
    }
    function t(key) {
        var table = STR[lang()] || STR.id;
        return table[key] || STR.id[key] || key;
    }
    function catLabel(cat) {
        var table = CAT_LABEL[lang()] || CAT_LABEL.id;
        return table[cat] || cat;
    }

    function clockEnabled() {
        return storageGet(CLOCK_KEY) !== '0';
    }
    function setClockEnabled(v) {
        storageSet(CLOCK_KEY, v ? '1' : '0');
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
            // YouTube's player has no reliable "back to adaptive" call, so
            // Auto only clears the lock; it applies from the next video.
            lastQualityKey = '';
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
        // A quality switch reloads the media pipeline; stacking another one
        // while it settles can leave the player stuck. Wait between changes.
        if (Date.now() < qualityBusyUntil) return;
        playerCall('setPlaybackQualityRange', [q, q]);
        lastQualityKey = key;
        qualityBusyUntil = Date.now() + 8000;
        // A quality switch reloads the media pipeline; nudge playback if the
        // new stream does not start on its own.
        setTimeout(function () {
            var v = document.querySelector('video');
            if (!v || v.videoWidth === 0) playerCall('playVideo');
        }, 4000);
    }
    function cycleQuality() {
        var idx = QUALITIES.indexOf(currentQuality());
        storageSet(QUALITY_KEY, QUALITIES[(idx + 1) % QUALITIES.length]);
        applyQuality(true);
    }

    function subtitlesOn() {
        var p = playerEl();
        try { return !!(p && p.isSubtitlesOn && p.isSubtitlesOn()); } catch (_) { return false; }
    }
    function toggleSubtitles() {
        // The caption track list is built asynchronously after the module is
        // created; toggling too early does nothing. Poll briefly, then toggle.
        playerCall('createSubtitlesModuleIfNeeded');
        var tries = 0;
        var timer = setInterval(function () {
            var p = playerEl();
            var list = [];
            var on = false;
            try { list = p && p.getOption ? p.getOption('captions', 'tracklist') : []; } catch (_) {}
            try { on = !!(p && p.isSubtitlesOn && p.isSubtitlesOn()); } catch (_) {}
            tries++;
            if (on || (list && list.length) || tries > 6) {
                clearInterval(timer);
                playerCall('toggleSubtitlesOn');
            }
        }, 500);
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

    function currentSpeed() {
        var v = parseFloat(storageGet(SPEED_KEY));
        return isFinite(v) && v > 0 ? v : 1;
    }
    function applySpeed() {
        var s = currentSpeed();
        var p = playerEl();
        if (p && typeof p.setPlaybackRate === 'function') {
            var cur = 0;
            try { cur = p.getPlaybackRate ? p.getPlaybackRate() : 0; } catch (_) {}
            if (!cur || Math.abs(cur - s) > 0.001) playerCall('setPlaybackRate', [s]);
            return;
        }
        var v = document.querySelector('video');
        if (!v) return;
        if (Math.abs(v.playbackRate - s) > 0.001) {
            try { v.playbackRate = s; } catch (_) {}
        }
    }
    function cycleSpeed() {
        var idx = SPEEDS.indexOf(currentSpeed());
        storageSet(SPEED_KEY, String(SPEEDS[(idx + 1) % SPEEDS.length]));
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
    function cycleSleep() {
        var idx = SLEEP_OPTIONS.indexOf(sleepMinutes());
        var next = SLEEP_OPTIONS[(idx + 1) % SLEEP_OPTIONS.length];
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
        var vid = videoIdFromHash();
        if (vid) loadSegments(vid);
        closeMenu();
        toast(t('resetDone'));
    }

    setInterval(applySpeed, 1000);
    setInterval(function () { applyQuality(false); }, 3000);
    setInterval(applyAutonav, 5000);
    setInterval(sleepTick, 1000);

    function categoryRows() {
        var rows = [];
        for (var i = 0; i < CATS.length; i++) {
            (function (cat) {
                rows.push({
                    label: t('category') + catLabel(cat),
                    value: categoryEnabled(cat) ? t('on') : t('off'),
                    change: function () {
                        setCategoryEnabled(cat, !categoryEnabled(cat));
                        reloadSegments();
                    }
                });
            })(CATS[i]);
        }
        rows.push({
            label: t('back'),
            value: '',
            change: function () { menuPage = 'main'; menuIndex = 1; renderMenu(); }
        });
        return rows;
    }

    function menuRows() {
        if (menuPage === 'categories') return categoryRows();
        var rows = [];
        rows.push({
            label: t('sponsor'),
            value: (sbEnabled() ? t('on') : t('off')) + ' \u00b7 ' + segments.length + ' ' + t('segments'),
            change: function () {
                setSbEnabled(!sbEnabled());
                refreshSb();
            }
        });
        rows.push({
            label: t('categories'),
            value: wantedCategories().length + '/' + CATS.length + ' \u25b8',
            change: function () { menuPage = 'categories'; menuIndex = 0; renderMenu(); }
        });
        rows.push({
            label: t('clock'),
            value: clockEnabled() ? t('on') : t('off'),
            change: function () { setClockEnabled(!clockEnabled()); }
        });
        rows.push({
            label: t('quality'),
            value: qualityLabel(currentQuality()),
            change: cycleQuality
        });
        rows.push({
            label: t('subtitles'),
            value: subtitlesOn() ? t('on') : t('off'),
            change: function () {
                toggleSubtitles();
                setTimeout(function () { if (menuOpen()) renderMenu(); }, 2000);
            }
        });
        rows.push({
            label: t('autoplay'),
            value: autonavEnabled() ? t('on') : t('off'),
            change: cycleAutonav
        });
        rows.push({
            label: t('speed'),
            value: currentSpeed() + '\u00d7',
            change: cycleSpeed
        });
        rows.push({
            label: t('sleep'),
            value: sleepLabel(),
            change: cycleSleep
        });
        rows.push({
            label: t('language'),
            value: lang() === 'id' ? 'Indonesia' : 'English',
            change: function () { storageSet(LANG_KEY, lang() === 'id' ? 'en' : 'id'); }
        });
        rows.push({
            label: t('reset'),
            value: '',
            change: resetSettings
        });
        rows.push({
            label: t('close'),
            value: '',
            change: function () { closeMenu(); }
        });
        return rows;
    }

    function ensureMenu() {
        if (menuEl) return;
        menuEl = document.createElement('div');
        menuEl.id = MENU_ID;
        menuEl.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;' +
            'z-index:2147483646;display:none;align-items:center;justify-content:center;' +
            'background:rgba(0,0,0,.55);font-family:Arial,sans-serif;';
        var panel = document.createElement('div');
        panel.style.cssText = 'width:640px;max-width:86%;background:rgba(15,15,15,.97);' +
            'border:2px solid rgba(255,255,255,.25);border-radius:10px;' +
            'padding:18px 22px;color:#f1f1f1;box-shadow:0 12px 40px rgba(0,0,0,.6);';
        menuTitle = document.createElement('div');
        menuTitle.style.cssText = 'font-size:24px;font-weight:bold;margin-bottom:14px;';
        menuList = document.createElement('div');
        menuList.style.cssText = 'max-height:64vh;overflow-y:auto;position:relative;';
        menuHint = document.createElement('div');
        menuHint.style.cssText = 'margin-top:14px;font-size:14px;color:rgba(255,255,255,.6);';
        panel.appendChild(menuTitle);
        panel.appendChild(menuList);
        panel.appendChild(menuHint);
        menuEl.appendChild(panel);
        (document.body || document.documentElement).appendChild(menuEl);
    }

    function renderMenu() {
        ensureMenu();
        var rows = menuRows();
        if (menuIndex >= rows.length) menuIndex = rows.length - 1;
        if (menuIndex < 0) menuIndex = 0;
        menuTitle.textContent = t('title');
        menuHint.textContent = t('hint');
        menuList.textContent = '';
        var off = t('off');
        for (var i = 0; i < rows.length; i++) {
            var row = document.createElement('div');
            row.style.cssText = 'display:flex;justify-content:space-between;' +
                'align-items:center;padding:5px 10px;border-radius:6px;font-size:17px;' +
                (i === menuIndex ? 'background:rgba(255,255,255,.22);' : '');
            var label = document.createElement('span');
            label.textContent = rows[i].label;
            var value = document.createElement('span');
            value.textContent = rows[i].value;
            value.style.cssText = 'font-weight:bold;color:' +
                (rows[i].value.indexOf(off) === 0 ? 'rgba(255,255,255,.5)' : '#7ee787') + ';';
            row.appendChild(label);
            row.appendChild(value);
            menuList.appendChild(row);
        }
        scrollSelected();
        // Something in the TV page resets the list scroll right after the key
        // event, so re-apply it once the event loop has settled.
        setTimeout(scrollSelected, 60);
    }

    function updateMenuHint() {
        var base = menuPage === 'categories' ? t('hintBack') : t('hint');
        menuHint.textContent = base;
        if (menuList.scrollHeight > menuList.clientHeight + 1) {
            var atTop = menuList.scrollTop <= 0;
            var atBottom = menuList.scrollTop + menuList.clientHeight >= menuList.scrollHeight - 1;
            menuHint.textContent = base + (atTop ? '  \u25bc' : (atBottom ? '  \u25b2' : '  \u25b2\u25bc'));
        }
    }

    function scrollSelected() {
        if (!menuList) return;
        var sel = menuList.children[menuIndex];
        if (sel) {
            if (sel.offsetTop < menuList.scrollTop) {
                menuList.scrollTop = sel.offsetTop;
            } else if (sel.offsetTop + sel.offsetHeight > menuList.scrollTop + menuList.clientHeight) {
                menuList.scrollTop = sel.offsetTop + sel.offsetHeight - menuList.clientHeight;
            }
        }
        updateMenuHint();
    }

    function menuOpen() {
        return !!(menuEl && menuEl.style.display !== 'none');
    }
    function openMenu() {
        ensureMenu();
        menuPage = 'main';
        menuIndex = 0;
        menuEl.style.display = 'flex';
        renderMenu();
    }
    function closeMenu() {
        if (menuEl) menuEl.style.display = 'none';
    }
    function menuMove(delta) {
        var len = menuRows().length;
        menuIndex = (menuIndex + delta + len) % len;
        renderMenu();
    }
    function menuChange() {
        var rows = menuRows();
        var row = rows[menuIndex];
        if (!row) return;
        row.change();
        if (menuOpen()) renderMenu();
    }
    function consume(evt) {
        menuGuardUntil = Date.now() + 400;
        evt.preventDefault();
        evt.stopPropagation();
        if (evt.stopImmediatePropagation) evt.stopImmediatePropagation();
    }

    window.addEventListener('keydown', function (evt) {
        var code = evt.keyCode;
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
        if (!menuOpen()) return;
        if (code === KEY_UP) menuMove(-1);
        else if (code === KEY_DOWN) menuMove(1);
        else if (code === KEY_LEFT || code === KEY_RIGHT || code === KEY_ENTER) menuChange();
        else if (code === KEY_BACK || code === KEY_ESC) {
            if (menuPage === 'categories') {
                menuPage = 'main';
                menuIndex = 1;
                renderMenu();
            } else {
                closeMenu();
            }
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

    /* ---------- stop playback after leaving the watch page ---------- */

    // YouTube TV can leave the video playing (audio in the background) when
    // the user goes back to browse. Pause every video shortly after the watch
    // page is gone, for a few seconds, so late/replacement elements are caught.
    var nonWatchSince = 0;
    var pauseUntil = 0;
    function pageTick() {
        var body = document.body;
        var isWatch = !!(body && body.classList && body.classList.contains('WEB_PAGE_TYPE_WATCH'));
        if (isWatch) {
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
    setInterval(pageTick, 500);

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
        if (evt.keyCode === KEY_GREEN) {
            // Hold Green for a second as an alternative way to open the menu,
            // for remotes that never deliver the Yellow key.
            if (greenHoldStart && !greenMenuOpened && Date.now() - greenHoldStart > 800) {
                greenMenuOpened = true;
                openMenu();
                return;
            }
            if (!once(KEY_GREEN)) return;
            greenHoldStart = Date.now();
            greenMenuOpened = false;
            var on = !sbEnabled();
            setSbEnabled(on);
            refreshSb();
            toast(on ? 'SponsorBlock: ON' : 'SponsorBlock: OFF');
        } else if (evt.keyCode === KEY_BLUE) {
            if (!once(KEY_BLUE)) return;
            toast('Memuat ulang...');
            try { window.opener.postMessage({ action: 'reload' }, '*'); } catch (_) {}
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
        quality: currentQuality,
        subtitlesOn: subtitlesOn,
        autonavEnabled: autonavEnabled,
        sleepMinutes: sleepMinutes,
        lang: lang,
        segments: function () { return segments.slice(); },
        currentVideoId: function () { return currentVideoId; },
        isAdUrl: isAdUrl
    };
})();
