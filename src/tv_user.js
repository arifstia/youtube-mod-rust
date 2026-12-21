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

    /* ---------- settings menu ---------- */

    // Yellow opens a small overlay so everything can be changed from the
    // couch: SponsorBlock master switch, every skip category and the clock.
    // Arrow keys move, Left/Right/OK change, Back closes.
    var MENU_ID = 'ytmod-tv-menu';
    var CLOCK_KEY = 'ytmod_clock_enabled';
    var CAT_LABEL = {
        sponsor: 'Sponsor',
        selfpromo: 'Promosi sendiri',
        interaction: 'Minta interaksi',
        intro: 'Intro',
        outro: 'Outro',
        preview: 'Preview',
        music_offtopic: 'Musik non-topik',
        filler: 'Filler'
    };
    var menuEl = null;
    var menuList = null;
    var menuIndex = 0;
    var menuGuardUntil = 0;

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

    function menuRows() {
        var rows = [];
        rows.push({
            label: 'SponsorBlock',
            value: sbEnabled() ? 'AKTIF' : 'MATI',
            change: function () {
                setSbEnabled(!sbEnabled());
                refreshSb();
            }
        });
        for (var i = 0; i < CATS.length; i++) {
            (function (cat) {
                rows.push({
                    label: 'Kategori: ' + (CAT_LABEL[cat] || cat),
                    value: categoryEnabled(cat) ? 'AKTIF' : 'MATI',
                    change: function () {
                        setCategoryEnabled(cat, !categoryEnabled(cat));
                        reloadSegments();
                    }
                });
            })(CATS[i]);
        }
        rows.push({
            label: 'Jam digital',
            value: clockEnabled() ? 'AKTIF' : 'MATI',
            change: function () { setClockEnabled(!clockEnabled()); }
        });
        rows.push({
            label: 'Tutup',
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
        var title = document.createElement('div');
        title.textContent = 'Pengaturan YouTube Mod';
        title.style.cssText = 'font-size:24px;font-weight:bold;margin-bottom:14px;';
        menuList = document.createElement('div');
        var hint = document.createElement('div');
        hint.textContent = 'Atas/Bawah: pilih  ·  Kiri/Kanan/OK: ubah  ·  Kembali: tutup';
        hint.style.cssText = 'margin-top:14px;font-size:14px;color:rgba(255,255,255,.6);';
        panel.appendChild(title);
        panel.appendChild(menuList);
        panel.appendChild(hint);
        menuEl.appendChild(panel);
        (document.body || document.documentElement).appendChild(menuEl);
    }

    function renderMenu() {
        ensureMenu();
        var rows = menuRows();
        if (menuIndex >= rows.length) menuIndex = rows.length - 1;
        if (menuIndex < 0) menuIndex = 0;
        menuList.textContent = '';
        for (var i = 0; i < rows.length; i++) {
            var row = document.createElement('div');
            row.style.cssText = 'display:flex;justify-content:space-between;' +
                'align-items:center;padding:7px 12px;border-radius:6px;font-size:18px;' +
                (i === menuIndex ? 'background:rgba(255,255,255,.22);' : '');
            var label = document.createElement('span');
            label.textContent = rows[i].label;
            var value = document.createElement('span');
            value.textContent = rows[i].value;
            value.style.cssText = 'font-weight:bold;color:' +
                (rows[i].value === 'MATI' ? 'rgba(255,255,255,.5)' : '#7ee787') + ';';
            row.appendChild(label);
            row.appendChild(value);
            menuList.appendChild(row);
        }
    }

    function menuOpen() {
        return !!(menuEl && menuEl.style.display !== 'none');
    }
    function openMenu() {
        ensureMenu();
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
        else if (code === KEY_BACK || code === KEY_ESC) closeMenu();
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
        version: 2,
        sbEnabled: sbEnabled,
        categoryEnabled: categoryEnabled,
        clockEnabled: clockEnabled,
        menuOpen: menuOpen,
        openMenu: openMenu,
        closeMenu: closeMenu,
        segments: function () { return segments.slice(); },
        currentVideoId: function () { return currentVideoId; },
        isAdUrl: isAdUrl
    };
})();
