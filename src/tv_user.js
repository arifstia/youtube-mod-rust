/*
 * YouTube Mod Rust — TV user script (self-contained, no external dependency).
 *
 * Injected into the YouTube TV document by the Rust loader. Provides:
 *  - SponsorBlock: fetch segments from sponsor.ajay.app and auto-skip them.
 *  - Ad request blocking: drop requests to known ad hosts (fetch + XHR).
 *  - UI cleanup: no black boxes behind watch-overlay titles/metadata, dots,
 *    timestamps and controls (strips YouTube TV's low-end `app-quality-root`
 *    profile plus a few targeted overrides).
 *  - Remote shortcuts: Green = SponsorBlock ON/OFF, Blue = reload the app.
 *
 * Settings live in localStorage:
 *  - ytmod_sb_enabled     '0' disables SponsorBlock (default: enabled)
 *  - ytmod_sb_categories  JSON object overriding category defaults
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
    var KEY_BLUE = 406;

    try { tizen.tvinputdevice.registerKey('ColorF0Green'); } catch (_) {}
    try { tizen.tvinputdevice.registerKey('ColorF0Blue'); } catch (_) {}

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
            '.app-quality-root .V7jTHe,.app-quality-root .g6XRz{background-color:transparent !important;}' +
            '.app-quality-root .h51Ydb .QFqCxd::before{background-color:transparent !important;}' +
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

    /* ---------- remote shortcuts ---------- */

    var lastKeyCode = 0;
    var lastKeyAt = 0;
    function once(code) {
        var now = Date.now();
        if (code === lastKeyCode && now - lastKeyAt < 300) return false;
        lastKeyCode = code;
        lastKeyAt = now;
        return true;
    }

    window.addEventListener('keydown', function (evt) {
        if (evt.keyCode === KEY_GREEN) {
            if (!once(KEY_GREEN)) return;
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
        version: 1,
        sbEnabled: sbEnabled,
        segments: function () { return segments.slice(); },
        currentVideoId: function () { return currentVideoId; },
        isAdUrl: isAdUrl
    };
})();
