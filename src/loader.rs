//! Loader utama: padanan Rust dari seluruh script pada index.html asli.
//!
//! Alur: buka window 'app' (about:blank) -> fetch youtube.com/tv ->
//! parse HTML -> suntikkan script Tizen + TV user script kita ke <head> ->
//! tulis hasil parse ke window baru. Interval memantau app.tizen dan
//! reload bila hilang. Pesan 'exit' (dari tombol Exit remote) menutup
//! aplikasi lewat tizen.application.

use std::cell::RefCell;

use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::JsFuture;
use web_sys::{MessageEvent, Window};

use crate::scripts::{inject_script, user_script_text};

const HASH: &str = "/";
const YT_TV_URL: &str = "https://www.youtube.com/tv";
const WINDOW_FEATURES: &str =
    "scrollbars=no,resizable=no,status=no,location=no,toolbar=no,menubar=no";
const CHECK_INTERVAL_MS: i32 = 1500;

thread_local! {
    static APP_WINDOW: RefCell<Option<Window>> = RefCell::new(None);
}

fn log_err(context: &str, err: &JsValue) {
    web_sys::console::log_1(&JsValue::from(format!("[youtube_loader] {context}: {err:?}")));
}

fn set_status(msg: &str) {
    if let Some(doc) = get_window().document() {
        if let Some(el) = doc.get_element_by_id("ytmod-status") {
            el.set_text_content(Some(msg));
        }
    }
}

fn get_window() -> Window {
    web_sys::window().expect("window tidak tersedia")
}

fn reflect_get(obj: &JsValue, key: &str) -> Result<JsValue, JsValue> {
    js_sys::Reflect::get(obj, &JsValue::from(key))
}

fn call_method(obj: &JsValue, name: &str, args: &[JsValue]) -> Result<JsValue, JsValue> {
    let func: js_sys::Function = reflect_get(obj, name)?.unchecked_into();
    let arr = js_sys::Array::new();
    for arg in args {
        arr.push(arg);
    }
    func.apply(obj, &arr)
}

fn call_method0(obj: &JsValue, name: &str) -> Result<JsValue, JsValue> {
    call_method(obj, name, &[])
}

fn app_window() -> Option<Window> {
    APP_WINDOW.with(|app| app.borrow().clone())
}

fn set_app_window(app: Option<Window>) {
    APP_WINDOW.with(|slot| *slot.borrow_mut() = app);
}

fn close_app_window() {
    let app = APP_WINDOW.with(|slot| slot.borrow_mut().take());
    if let Some(app) = app {
        let _ = app.close();
    }
}

/// tizen.application.getCurrentApplication().exit() bila API-nya ada.
fn tizen_exit() {
    let win = get_window();
    let win_js = JsValue::from(win);
    let result = (|| -> Result<(), JsValue> {
        let tizen = reflect_get(&win_js, "tizen")?;
        let application = reflect_get(&tizen, "application")?;
        let current = call_method0(&application, "getCurrentApplication")?;
        call_method0(&current, "exit")?;
        Ok(())
    })();
    if let Err(err) = result {
        log_err("tizen exit gagal", &err);
    }
}

fn exit_app() {
    close_app_window();
    let callback: Closure<dyn FnMut()> = Closure::new(move || tizen_exit());
    let _ = get_window().set_timeout_with_callback_and_timeout_and_arguments_0(
        callback.as_ref().unchecked_ref(),
        150,
    );
    callback.forget();
}

fn run() {
    let callback: Closure<dyn FnMut()> = Closure::new(move || open_app());
    let _ = get_window().set_timeout_with_callback_and_timeout_and_arguments_0(
        callback.as_ref().unchecked_ref(),
        50,
    );
    callback.forget();
}

fn reload() {
    close_app_window();
    run();
}

fn check_app_tizen() {
    let Some(app) = app_window() else {
        return;
    };
    let app_js = JsValue::from(app);
    match reflect_get(&app_js, "tizen") {
        Ok(tizen) if tizen.is_undefined() => reload(),
        Ok(_) => {}
        Err(_) => reload(),
    }
}

fn open_app() {
    let win = get_window();
    match win.open_with_url_and_target_and_features("about:blank", "app", WINDOW_FEATURES) {
        Ok(Some(app)) => {
            set_app_window(Some(app));
            wasm_bindgen_futures::spawn_local(async move {
                do_thing().await;
            });
        }
        Ok(None) => {
            log_err("window.open diblokir", &JsValue::NULL);
            set_status("Jendela aplikasi diblokir. Tekan OK/klik untuk membuka ulang.");
        }
        Err(err) => {
            log_err("window.open gagal", &err);
            set_status("Gagal membuka jendela aplikasi. Tekan OK/klik untuk mencoba lagi.");
        }
    }
}

async fn do_thing() {
    let Some(app) = app_window() else {
        return;
    };
    let win = get_window();

    let promise = win.fetch_with_str(YT_TV_URL);
    let response_js = match JsFuture::from(promise).await {
        Ok(v) => v,
        Err(err) => {
            log_err("fetch youtube.com/tv reject", &err);
            set_status("Gagal memuat YouTube TV. Periksa koneksi internet, lalu tekan OK/klik untuk mencoba lagi.");
            return;
        }
    };
    let response: web_sys::Response = response_js.unchecked_into();
    let text_promise = match response.text() {
        Ok(p) => p,
        Err(err) => {
            log_err("response.text() gagal", &err);
            return;
        }
    };
    let html_js = match JsFuture::from(text_promise).await {
        Ok(v) => v,
        Err(err) => {
            log_err("response.text() reject", &err);
            return;
        }
    };
    let Some(html) = html_js.as_string() else {
        log_err("respons bukan string", &JsValue::NULL);
        return;
    };

    let parsed = match web_sys::DomParser::new() {
        Ok(parser) => match parser.parse_from_string(&html, web_sys::SupportedType::TextHtml) {
            Ok(doc) => doc,
            Err(err) => {
                log_err("parseFromString gagal", &err);
                return;
            }
        },
        Err(err) => {
            log_err("konstruktor DOMParser gagal", &err);
            return;
        }
    };

    let Some(head) = parsed.head() else {
        log_err("head tidak ditemukan pada hasil parse", &JsValue::NULL);
        return;
    };

    // Script 1: replaceState + registerKey('Exit') + listener keydown.
    let script1 = match parsed.create_element("script") {
        Ok(el) => el,
        Err(err) => {
            log_err("createElement(script) gagal", &err);
            return;
        }
    };
    if let Err(err) = js_sys::Reflect::set(
        script1.as_ref(),
        &JsValue::from("textContent"),
        &JsValue::from(inject_script(HASH)),
    ) {
        log_err("set textContent script gagal", &err);
        return;
    }
    if let Err(err) = head.append_child(&script1) {
        log_err("appendChild script ke-1 gagal", &err);
        return;
    }

    // Script 2: TV user script milik proyek sendiri (SponsorBlock, blokir
    // request iklan, shortcut remote) — di-embed dari src/tv_user.js.
    let script2 = match parsed.create_element("script") {
        Ok(el) => el,
        Err(err) => {
            log_err("createElement(script user) gagal", &err);
            return;
        }
    };
    if let Err(err) = js_sys::Reflect::set(
        script2.as_ref(),
        &JsValue::from("textContent"),
        &JsValue::from(user_script_text()),
    ) {
        log_err("set textContent user script gagal", &err);
        return;
    }
    if let Err(err) = head.append_child(&script2) {
        log_err("appendChild script ke-2 gagal", &err);
        return;
    }

    // Serialisasi: doctype + outerHTML documentElement (padanan
    // new XMLSerializer().serializeToString(parsed.doctype) + outerHTML).
    let doctype_html = match parsed.doctype() {
        Some(dt) => format!("<!DOCTYPE {}>", dt.name()),
        None => String::new(),
    };
    let outer_html = match parsed.document_element() {
        Some(el) => match reflect_get(el.as_ref(), "outerHTML") {
            Ok(v) => v.as_string().unwrap_or_default(),
            Err(err) => {
                log_err("ambil outerHTML gagal", &err);
                return;
            }
        },
        None => {
            log_err("documentElement tidak ditemukan", &JsValue::NULL);
            return;
        }
    };
    let serialized = format!("{doctype_html}{outer_html}");

    let Some(doc) = app.document() else {
        log_err("document pada window app tidak ada", &JsValue::NULL);
        return;
    };
    let doc_js = JsValue::from(doc);
    if let Err(err) = call_method0(&doc_js, "open") {
        log_err("document.open gagal", &err);
        return;
    }
    if let Err(err) = call_method(&doc_js, "write", &[JsValue::from(serialized)]) {
        log_err("document.write gagal", &err);
        return;
    }
    if let Err(err) = call_method0(&doc_js, "close") {
        log_err("document.close gagal", &err);
    }
}

#[wasm_bindgen(start)]
pub fn start() {
    let win = get_window();

    // window.onclick versi asli: klik di mana pun pada halaman loader
    // membuka window app dan menjalankan doThing.
    let on_click: Closure<dyn FnMut()> = Closure::new(move || open_app());
    if let Err(err) =
        win.add_event_listener_with_callback("click", on_click.as_ref().unchecked_ref())
    {
        log_err("daftar listener click gagal", &err);
    }
    on_click.forget();

    // window.addEventListener('message', ... action === 'exit' -> exit(),
    // action === 'reload' -> buka ulang window app dengan injeksi segar).
    let on_message: Closure<dyn FnMut(MessageEvent)> = Closure::new(|event: MessageEvent| {
        let data = event.data();
        if let Ok(action) = reflect_get(&data, "action") {
            match action.as_string().as_deref() {
                Some("exit") => exit_app(),
                Some("reload") => reload(),
                _ => {}
            }
        }
    });
    if let Err(err) =
        win.add_event_listener_with_callback("message", on_message.as_ref().unchecked_ref())
    {
        log_err("daftar listener message gagal", &err);
    }
    on_message.forget();

    // setInterval: bila app.tizen undefined -> reload.
    let on_interval: Closure<dyn FnMut()> = Closure::new(move || check_app_tizen());
    if let Err(err) = win.set_interval_with_callback_and_timeout_and_arguments_0(
        on_interval.as_ref().unchecked_ref(),
        CHECK_INTERVAL_MS,
    ) {
        log_err("pasang interval gagal", &err);
    }
    on_interval.forget();

    run();
}
