//! Teks script yang disuntikkan ke halaman YouTube hasil fetch.
//! Berbasis script index.html asli, ditambah pembuang iklan (patch JSON.parse)
//! dan jam digital kecil (toggle), plus TV user script kita sendiri
//! (`tv_user.js`: SponsorBlock, blokir request iklan, shortcut remote).

/// Script pertama: arahkan URL ke youtube.com/tv#<hash>, buang iklan dari
/// respons player (patch JSON.parse), daftarkan tombol Exit/Red pada remote
/// Tizen, teruskan Exit ke opener, dan tampilkan jam digital kecil di pojok
/// kanan atas (toggle tombol Merah, disimpan di localStorage).
pub fn inject_script(hash: &str) -> String {
    const TEMPLATE: &str = r#"history.replaceState({}, '', 'https://www.youtube.com/tv#__HASH__');

(function() {
    var CLOCK_ID = 'ytmod-clock';
    var KEY = 'ytmod_clock_enabled';
    var EXIT = 10182;
    var RED = 403;

    // No-ads: patch JSON.parse agar respons player tidak pernah memuat slot iklan.
    if (!window.__ytmodAdBlock) {
        window.__ytmodAdBlock = true;
        var origParse = JSON.parse;
        JSON.parse = function() {
            var res = origParse.apply(this, arguments);
            try {
                if (res && typeof res === 'object') {
                    if (Array.isArray(res.adPlacements)) res.adPlacements = [];
                    if (Array.isArray(res.adSlots)) res.adSlots = [];
                    if (res.playerAds) res.playerAds = false;
                    if (res.adBreakHeartbeatParams) res.adBreakHeartbeatParams = '';
                    if (res.paidContentOverlay) res.paidContentOverlay = null;
                }
            } catch (_) {}
            return res;
        };
    }

    try { tizen.tvinputdevice.registerKey('Exit'); } catch (_) {}
    try { tizen.tvinputdevice.registerKey('ColorF0Red'); } catch (_) {}

    function enabled() {
        try { return localStorage.getItem(KEY) !== '0'; } catch (_) { return true; }
    }
    function setEnabled(v) {
        try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (_) {}
    }
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    function fmt(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

    function ensureClock() {
        var el = document.getElementById(CLOCK_ID);
        if (el) return el;
        el = document.createElement('div');
        el.id = CLOCK_ID;
        el.style.position = 'fixed';
        el.style.top = '18px';
        el.style.right = '24px';
        el.style.zIndex = '2147483647';
        el.style.padding = '4px 8px';
        el.style.borderRadius = '4px';
        el.style.background = 'rgba(0,0,0,0.45)';
        el.style.color = '#fff';
        el.style.fontFamily = 'Arial, sans-serif';
        el.style.fontSize = '18px';
        el.style.fontWeight = 'bold';
        el.style.lineHeight = '1';
        el.style.pointerEvents = 'none';
        el.style.letterSpacing = '0.5px';
        (document.body || document.documentElement).appendChild(el);
        return el;
    }

    function render() {
        var el = document.getElementById(CLOCK_ID);
        if (!enabled()) {
            if (el) el.style.display = 'none';
            return;
        }
        el = ensureClock();
        el.style.display = 'block';
        var t = fmt(new Date());
        if (el.textContent !== t) el.textContent = t;
    }

    function toast(msg) {
        var t = document.createElement('div');
        t.textContent = msg;
        t.style.position = 'fixed';
        t.style.top = '52px';
        t.style.right = '24px';
        t.style.zIndex = '2147483647';
        t.style.padding = '6px 10px';
        t.style.borderRadius = '4px';
        t.style.background = 'rgba(0,0,0,0.75)';
        t.style.color = '#fff';
        t.style.fontFamily = 'Arial, sans-serif';
        t.style.fontSize = '16px';
        t.style.pointerEvents = 'none';
        (document.body || document.documentElement).appendChild(t);
        setTimeout(function() { if (t.parentNode) t.parentNode.removeChild(t); }, 1500);
    }

    render();
    setInterval(render, 1000);

    var lastKeyCode = 0;
    var lastKeyAt = 0;
    function once(code) {
        var now = Date.now();
        if (code === lastKeyCode && now - lastKeyAt < 300) return false;
        lastKeyCode = code;
        lastKeyAt = now;
        return true;
    }

    window.addEventListener('keydown', function(evt) {
        if (evt.keyCode === EXIT) {
            if (!once(EXIT)) return;
            window.opener.postMessage({action: 'exit'}, '*');
            return;
        }
        if (evt.keyCode === RED) {
            if (!once(RED)) return;
            var on = !enabled();
            setEnabled(on);
            render();
            toast(on ? 'Jam: ON' : 'Jam: OFF');
        }
    }, true);
})();"#;
    TEMPLATE.replace("__HASH__", hash)
}

/// Script kedua: TV user script milik proyek sendiri (SponsorBlock, blokir
/// request iklan, shortcut remote). Di-embed saat kompilasi dari `src/tv_user.js`.
pub fn user_script_text() -> &'static str {
    include_str!("tv_user.js")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inject_script_contains_expected_parts() {
        let s = inject_script("/");
        assert!(s.contains("https://www.youtube.com/tv#"), "url: {s}");
        assert!(s.contains("tizen.tvinputdevice.registerKey('Exit')"), "registerKey: {s}");
        assert!(s.contains("10182"), "keyCode exit: {s}");
        assert!(s.contains("postMessage({action: 'exit'}, '*')"), "postMessage: {s}");
        assert!(s.contains("ytmod-clock"), "clock id: {s}");
        assert!(s.contains("ColorF0Red"), "red key: {s}");
        assert!(s.contains("ytmod_clock_enabled"), "storage key: {s}");
        assert!(s.contains("__ytmodAdBlock"), "adblock flag: {s}");
        assert!(s.contains("res.adPlacements = []"), "strip adPlacements: {s}");
        assert!(s.contains("res.adSlots = []"), "strip adSlots: {s}");
        assert!(s.contains("res.playerAds = false"), "strip playerAds: {s}");
        assert!(!s.contains("__HASH__"), "placeholder harus terganti: {s}");
    }

    #[test]
    fn inject_script_uses_given_hash() {
        let s = inject_script("/watch");
        assert!(s.contains("https://www.youtube.com/tv#/watch"), "url: {s}");
    }

    #[test]
    fn user_script_has_adblock_and_sponsorblock() {
        let s = user_script_text();
        assert!(s.contains("sponsor.ajay.app/api/skipSegments"), "sponsorblock api: {s}");
        assert!(s.contains("doubleclick.net"), "ad host: {s}");
        assert!(s.contains("v.currentTime = s.end"), "skip logic: {s}");
        assert!(s.contains("ytmod_sb_enabled"), "storage key: {s}");
        assert!(s.contains("ColorF1Green"), "green key: {s}");
        assert!(s.contains("yt-formatted-string{background-color:transparent !important;}"), "transparent judul: {s}");
        assert!(s.contains("app-quality-root"), "strip app-quality-root: {s}");
        assert!(s.contains(".clJQEe{background-color:rgba(255,255,255,.1) !important;}"), "pill kanan: {s}");
        assert!(s.contains(".QFqCxd::before"), "titik metadata: {s}");
        assert!(s.contains("ytlr-video-metadata-line span::before"), "titik metadata semantik: {s}");
        assert!(s.contains("ColorF2Yellow"), "yellow key: {s}");
        assert!(s.contains("ColorF3Blue"), "blue key: {s}");
        assert!(s.contains("ytmod-tv-menu"), "menu id: {s}");
        assert!(s.contains("m-shell"), "layout menu: {s}");
        assert!(s.contains("tabBlock"), "tab menu: {s}");
        assert!(s.contains("Kategori: "), "menu kategori: {s}");
        assert!(s.contains("ytmod_clock_enabled"), "clock key: {s}");
        assert!(s.contains("ytmod_speed"), "kecepatan: {s}");
        assert!(s.contains("lrclib.net"), "lirik karaoke: {s}");
        assert!(s.contains("ytmod_karaoke"), "karaoke key: {s}");
        assert!(s.contains("ytmod_lrc_offsets"), "offset lirik: {s}");
        assert!(s.contains("yk-cur"), "overlay karaoke: {s}");
        assert!(s.contains("ytmod_quality"), "kualitas: {s}");
        assert!(s.contains("ytmod_autonav"), "autoplay: {s}");
        assert!(s.contains("setPlaybackQualityRange"), "api kualitas: {s}");
        assert!(s.contains("toggleSubtitlesOn"), "api subtitle: {s}");
        assert!(s.contains("setAutonavState"), "api autoplay: {s}");
        assert!(s.contains("ytmod_sleep_until"), "sleep timer: {s}");
        assert!(s.contains("ytmod_lang"), "bahasa menu: {s}");
        assert!(s.contains("Pengaturan direset"), "reset pengaturan: {s}");
        assert!(s.contains("ytmod_adblock_enabled"), "adblock toggle key: {s}");
        assert!(s.contains("ytmod_dim"), "dim key: {s}");
        assert!(s.contains("ytmod_lrc_size"), "lyrics size key: {s}");
        assert!(s.contains("ytmod_vocal_strength"), "vocal strength key: {s}");
        assert!(s.contains("ytmod_mic_echo"), "mic echo key: {s}");
        assert!(s.contains("MediaRewind"), "undo skip key: {s}");
        assert!(s.contains("tabKaraoke"), "karaoke tab: {s}");
        assert!(s.contains("maxresdefault.jpg"), "thumbnail full hd: {s}");
        assert!(s.contains("ytmod_thumb_quality"), "thumbnail quality key: {s}");
        assert!(s.contains("thumbsUpgraded"), "thumbnail hook: {s}");
        assert!(!s.contains("@foxreis/tizentube"), "tanpa dependensi tizentube: {s}");
    }
}
