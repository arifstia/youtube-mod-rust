(function () {
    'use strict';

    var YT_TV_URL = 'https://www.youtube.com/tv';
    var COBALT_UA = 'Mozilla/5.0 (Linux arm64-v8a; Android 10) Cobalt/26.android.1.1036487-gold (unlike Gecko) v8/11.4.183.40-jit gles Starboard/17, Sony_ATV_sdm845_13140765/52.1.C.0.268 (KDDI, SOV38) com.google.android.youtube.tv/6.52.303';
    var SAMSUNG_COBALT_UA = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 10.0) Cobalt/25.lts.60.1035053-gold (unlike Gecko) v8/8.8.278.8-jit gles Starboard/15, Samsung_TV_KANTSU2E_2025/KANTSU2E (2103.1) (Samsung, UA50UE100FKXXD, Wired)';
    var COBALT27_UA = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 10.0) Cobalt/27.lts.30.1041523-gold (unlike Gecko) v8/12.6.228.20-jit gles Starboard/18, Samsung_TV_KANTSU2E_2025/KANTSU2E (2103.1) (Samsung, UA50UE100FKXXD, Wired)';
    var WINDOW_FEATURES = 'scrollbars=no,resizable=no,status=no,location=no,toolbar=no,menubar=no';
    var OFFICIAL_REPO = 'github.com/arifstia/youtube-mod-rust';
    var EXPECTED_TV_SHA256 = '__AUTO_TV_SHA256__';
    var EXPECTED_INDEX_SHA256 = '__AUTO_INDEX_SHA256__';
    var integrityChecked = false;

    function toHex(buf) {
        var bytes = new Uint8Array(buf);
        var out = '';
        for (var i = 0; i < bytes.length; i++) {
            var h = bytes[i].toString(16);
            out += (h.length === 1 ? '0' : '') + h;
        }
        return out;
    }

    function sha256File(path, cb) {
        try {
            if (!window.crypto || !window.crypto.subtle || typeof window.crypto.subtle.digest !== 'function') {
                cb(null);
                return;
            }
            var xhr = new XMLHttpRequest();
            xhr.open('GET', path, true);
            xhr.responseType = 'arraybuffer';
            xhr.timeout = 5000;
            xhr.onreadystatechange = function () {
                if (xhr.readyState !== 4) return;
                if ((xhr.status === 200 || xhr.status === 0) && xhr.response) {
                    window.crypto.subtle.digest('SHA-256', xhr.response).then(
                        function (hash) { cb(toHex(hash)); },
                        function () { cb(null); }
                    );
                } else {
                    cb(null);
                }
            };
            xhr.onerror = function () { cb(null); };
            xhr.ontimeout = function () { cb(null); };
            xhr.send();
        } catch (_) {
            cb(null);
        }
    }

    function showTamperWarning() {
        var el = document.getElementById('tamper-warn');
        if (el) {
            el.textContent = L(
                'PERINGATAN: File aplikasi ini telah dimodifikasi dan bukan rilis resmi. Aplikasi ini GRATIS & dilarang diperjualbelikan. Unduh resmi di ' + OFFICIAL_REPO,
                'WARNING: This app has been modified and is not an official release. This app is FREE and must not be sold. Official repo: ' + OFFICIAL_REPO
            );
            el.style.display = 'block';
        }
    }

    function verifyIntegrity(done) {
        if (integrityChecked ||
            EXPECTED_TV_SHA256.indexOf('__AUTO_') === 0 ||
            EXPECTED_INDEX_SHA256.indexOf('__AUTO_') === 0) {
            done();
            return;
        }
        integrityChecked = true;
        var pending = 2;
        var tampered = false;
        var finish = function () {
            if (tampered) {
                showTamperWarning();
                setTimeout(done, 2800);
            } else {
                done();
            }
        };
        sha256File('tv_user.js', function (h1) {
            if (h1 && h1 !== EXPECTED_TV_SHA256) tampered = true;
            if (--pending === 0) finish();
        });
        sha256File('index.html', function (h2) {
            if (h2 && h2 !== EXPECTED_INDEX_SHA256) tampered = true;
            if (--pending === 0) finish();
        });
    }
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
    var NATIVE_UA_KEY = 'ytmod_native_ua';

    function isSpoofedUa(ua) {
        if (!ua) return true;
        return ua.indexOf('Cobalt/') !== -1 || ua.indexOf('SOV38') !== -1 || ua.indexOf('Sony_ATV_sdm845') !== -1 || ua.indexOf('KANTSU2E') !== -1;
    }

    function captureNativeUa() {
        try {
            var current = String((navigator && navigator.userAgent) || '');
            if (current && !isSpoofedUa(current)) {
                localStorage.setItem(NATIVE_UA_KEY, current);
            }
        } catch (_) {}
    }

    function getSavedNativeUa() {
        try {
            var saved = localStorage.getItem(NATIVE_UA_KEY) || '';
            return saved && !isSpoofedUa(saved) ? saved : '';
        } catch (_) {
            return '';
        }
    }

    function detectTizenVer() {
        try {
            if (window.tizen && window.tizen.systeminfo && typeof window.tizen.systeminfo.getCapability === 'function') {
                var pv = window.tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version');
                var pm = /(\d+(?:\.\d+)?)/.exec(String(pv || ''));
                if (pm) return pm[1];
            }
        } catch (_) {}
        var nat = getSavedNativeUa();
        var m = nat && nat.match(/Tizen\s*(\d+(?:\.\d+)?)/i);
        return m ? m[1] : '10.0';
    }

    function applyTizenVer(ua) {
        return ua.replace(/Tizen\s+\d+(?:\.\d+)?/i, 'Tizen ' + detectTizenVer());
    }
    function ensureUserAgent(done) {
        var called = false;
        var fire = function () { if (!called) { called = true; done(); } };
        var uaMode = 'cobalt';
        try { uaMode = localStorage.getItem('ytmod_ua_mode') || 'cobalt'; } catch (_) {}
        captureNativeUa();
        try {
            if (window.tizen && tizen.websetting && typeof tizen.websetting.setUserAgentString === 'function') {
                if (uaMode === 'native') {
                    var nativeUa = getSavedNativeUa();
                    tizen.websetting.setUserAgentString(nativeUa, fire, fire);
                } else if (uaMode === 'samsung') {
                    tizen.websetting.setUserAgentString(applyTizenVer(SAMSUNG_COBALT_UA), fire, fire);
                } else if (uaMode === 'cobalt27') {
                    tizen.websetting.setUserAgentString(applyTizenVer(COBALT27_UA), fire, fire);
                } else {
                    tizen.websetting.setUserAgentString(COBALT_UA, fire, fire);
                }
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
        else if (d.action === 'setUaMode' && (d.value === 'native' || d.value === 'cobalt' || d.value === 'samsung' || d.value === 'cobalt27')) {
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
                return;
            }
            if (cachedMod && appWin.__ytmodAlive !== true && appWin.document) {
                var head = appWin.document.head || appWin.document.documentElement;
                if (head) {
                    appWin.__ytmodAlive = true;
                    var sc = appWin.document.createElement('script');
                    sc.textContent = cachedMod;
                    head.appendChild(sc);
                    try { appWin.focus(); } catch (_) {}
                }
            }
        } catch (_) {}
    }, 3000);

    setTimeout(function () { verifyIntegrity(function () { launch(false); }); }, 80);
})();
