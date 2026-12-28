(function () {
    'use strict';

    var YT_TV_URL = 'https://www.youtube.com/tv';
    var COBALT_UA = 'Mozilla/5.0 (Linux arm64-v8a; Android 10) Cobalt/26.android.1.1036487-gold (unlike Gecko) v8/11.4.183.40-jit gles Starboard/17, Sony_ATV_sdm845_13140765/52.1.C.0.268 (KDDI, SOV38) com.google.android.youtube.tv/6.52.303';
    var WINDOW_FEATURES = 'scrollbars=no,resizable=no,status=no,location=no,toolbar=no,menubar=no';
    var appWin = null;
    var cachedMod = null;
    var isLaunching = false;
    var launchAt = 0;

    function isEn() {
        try { return localStorage.getItem('ytmod_lang') === 'en'; } catch (_) { return false; }
    }
    function L(idText, enText) { return isEn() ? enText : idText; }

    function setStatus(msg) {
        var el = document.getElementById('status');
        if (el) el.textContent = msg;
    }

    /* The UA has to be in place before the popup makes its first request:
     * youtube.com/tv picks the stream authority (and which resolutions exist)
     * from the client the UA advertises. Gating this on the Shorts toggle
     * meant a user who hid Shorts silently got the default Tizen UA and the
     * low-resolution profile. Fire-and-forget, then open the window. */
    function ensureUserAgent(done) {
        var called = false;
        var fire = function () { if (!called) { called = true; done(); } };
        var uaMode = 'cobalt';
        try { uaMode = localStorage.getItem('ytmod_ua_mode') || 'cobalt'; } catch (_) {}
        if (uaMode === 'native') {
            fire();
            return;
        }
        try {
            if (window.tizen && tizen.websetting && typeof tizen.websetting.setUserAgentString === 'function') {
                tizen.websetting.setUserAgentString(COBALT_UA, fire, fire);
                setTimeout(fire, 1500);
                return;
            }
        } catch (_) {}
        fire();
    }

    function loadModScript(cb) {
        if (cachedMod !== null) {
            cb(cachedMod);
            return;
        }
        var xhr = new XMLHttpRequest();
        xhr.open('GET', 'tv_user.js', true);
        xhr.timeout = 8000;
        xhr.onreadystatechange = function () {
            if (xhr.readyState !== 4) return;
            cachedMod = (xhr.status === 200 || xhr.status === 0) ? (xhr.responseText || '') : '';
            cb(cachedMod);
        };
        xhr.onerror = function () { cachedMod = ''; cb(''); };
        xhr.ontimeout = function () { cachedMod = ''; cb(''); };
        xhr.send();
    }

    function fetchHtml(url, cb) {
        var settled = false;
        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.timeout = 12000;
        xhr.onreadystatechange = function () {
            if (xhr.readyState !== 4 || settled) return;
            settled = true;
            if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText) {
                cb(null, xhr.responseText);
            } else {
                cb(new Error('HTTP ' + xhr.status));
            }
        };
        xhr.onerror = function () {
            if (settled) return;
            settled = true;
            cb(new Error('Koneksi gagal'));
        };
        xhr.ontimeout = function () {
            if (settled) return;
            settled = true;
            cb(new Error('Timeout'));
        };
        xhr.send();
    }

    function closeAppWin() {
        if (appWin) {
            try { appWin.close(); } catch (_) {}
            appWin = null;
        }
    }

    function exitApp() {
        isLaunching = true;
        closeAppWin();
        setTimeout(function () {
            try {
                tizen.application.getCurrentApplication().exit();
            } catch (_) {
                try { window.close(); } catch (__) {}
            }
        }, 150);
    }

    function launch(isReload) {
        if (isLaunching) return;
        isLaunching = true;
        launchAt = Date.now();
        closeAppWin();
        setStatus(L('Memuat YouTube...', 'Loading YouTube...'));

        var startOpen = function () {
            appWin = window.open('about:blank', 'yttv_app', WINDOW_FEATURES);
            if (!appWin) {
                isLaunching = false;
                setStatus(L('Jendela diblokir. Tekan OK untuk mencoba lagi.', 'Window blocked. Press OK to retry.'));
                return;
            }
            ensureUserAgent(function () {
                loadModScript(function (modCode) {
                    fetchHtml(YT_TV_URL, function (err, html) {
                        if (err || !html) {
                            isLaunching = false;
                            setStatus(L('Gagal memuat YouTube. Periksa internet lalu tekan OK.', 'Failed to load YouTube. Check internet and press OK.'));
                            return;
                        }
                        try {
                            var parser = new DOMParser();
                            var parsed = parser.parseFromString(html, 'text/html');
                            var head = parsed.head || parsed.getElementsByTagName('head')[0];
                            if (!head) {
                                isLaunching = false;
                                setStatus(L('Struktur halaman YouTube tidak ditemukan.', 'YouTube page structure not found.'));
                                return;
                            }
                            var s1 = parsed.createElement('script');
                            s1.textContent = "history.replaceState({}, '', 'https://www.youtube.com/tv#/');";
                            head.appendChild(s1);

                            if (modCode) {
                                var s2 = parsed.createElement('script');
                                s2.textContent = modCode;
                                head.appendChild(s2);
                            }

                            var doctype = parsed.doctype ? ('<!DOCTYPE ' + parsed.doctype.name + '>') : '';
                            var doc = appWin.document;
                            doc.open();
                            doc.write(doctype + parsed.documentElement.outerHTML);
                            doc.close();
                            isLaunching = false;
                        } catch (_) {
                            isLaunching = false;
                            setStatus(L('Gagal merender YouTube. Tekan OK untuk ulang.', 'Failed to render YouTube. Press OK to retry.'));
                        }
                    });
                });
            });
        };

        // Beri jeda sebentar saat reload agar renderer popup lama benar-benar ditutup Tizen
        setTimeout(startOpen, isReload ? 280 : 40);
    }

    window.addEventListener('message', function (evt) {
        var d = evt && evt.data;
        if (!d) return;
        if (d.action === 'exit') exitApp();
        else if (d.action === 'reload') launch(true);
        else if (d.action === 'setUaMode' && (d.value === 'native' || d.value === 'cobalt')) {
            try { localStorage.setItem('ytmod_ua_mode', d.value); } catch (_) {}
        } else if (d.action === 'setLang' && typeof d.value === 'string' && d.value.length <= 8) {
            try { localStorage.setItem('ytmod_lang', d.value); } catch (_) {}
        }
    });

    window.addEventListener('click', function () { launch(false); });
    window.addEventListener('keydown', function (e) {
        if (e.keyCode === 13) launch(false);
        else if (e.keyCode === 10182 || e.keyCode === 10009) exitApp();
    });

    // Watchdog hanya aktif setelah proses launch selesai & melewati masa tenggang 8 detik
    setInterval(function () {
        if (isLaunching || !appWin) return;
        if (Date.now() - launchAt < 8000) return;
        try {
            if (appWin.closed) {
                launch(true);
                return;
            }
            if (typeof appWin.tizen === 'undefined') {
                launch(true);
            }
        } catch (_) {}
    }, 3000);

    setTimeout(function () { launch(false); }, 80);
})();
