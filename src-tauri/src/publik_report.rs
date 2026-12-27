//! "Report a Bug": the call to publik, the window for the time before the sign-in, and the entries in the Help menu and
//! the Dock menu.
//!
//! The main window draws the button and the page itself (ui/src/report.ts). Before the sign-in there is no main window: the
//! sign-in dialog has a button "Report a Bug", and the page opens in a small window of its own. A report holds only
//! what the page shows: the person's text, the pictures they add, the version, the system, fixed names of pages and
//! error texts. Never a prompt, a chat or a file.
use crate::publik;
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::multipart::{Form, Part};
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window,
    WindowEvent,
};

/// The words of the button in the sign-in dialog and of the menu items.
pub const BUTTON: &str = "Report a Bug";
const MENU_ID: &str = "publik-report";
/// The page's own window, before the sign-in.
const LABEL: &str = "report";

/// The sign-in is complete, so the main window has the page.
static SIGNED_IN: AtomicBool = AtomicBool::new(false);
/// The main window must open the page. It asks when it starts and on each event, so a call before it listens is not lost.
static ASKED: AtomicBool = AtomicBool::new(false);

#[derive(serde::Deserialize)]
pub struct Report {
    description: String,
    email: String,
    screenshots: Vec<String>,
}

#[tauri::command]
pub async fn publik_report(report: Report) -> serde_json::Value {
    let url = format!("{}/api/report", publik::origin());
    let key = publik::read_credential().and_then(|c| c["key"].as_str().map(String::from));
    send(&url, key, report)
        .await
        .unwrap_or_else(|_| serde_json::json!({ "ok": false }))
}

/// The publik key of this computer goes with the report, when there is one. A bad key never stops a report.
async fn send(
    url: &str,
    key: Option<String>,
    report: Report,
) -> Result<serde_json::Value, Box<dyn std::error::Error + Send + Sync>> {
    let mut form = Form::new()
        .text("appSlug", publik::APP_SLUG)
        .text("surface", "in_app")
        .text("platform", std::env::consts::OS)
        .text("appVersion", publik::APP_VERSION)
        .text("description", report.description);
    if !report.email.is_empty() {
        form = form.text("email", report.email);
    }
    for (i, picture) in report.screenshots.iter().take(3).enumerate() {
        let part = Part::bytes(STANDARD.decode(picture)?)
            .file_name(format!("screenshot-{}.jpg", i + 1))
            .mime_str("image/jpeg")?;
        form = form.part("screenshots", part);
    }
    let mut call = reqwest::Client::new()
        .post(url)
        .timeout(Duration::from_secs(60))
        .multipart(form);
    if let Some(key) = key {
        call = call.bearer_auth(key);
    }
    Ok(call.send().await?.json().await?)
}

#[derive(serde::Serialize)]
pub struct Info {
    version: &'static str,
    /// A Mac's web view hides the version of macOS and the model.
    os: Option<String>,
}

#[tauri::command]
pub async fn publik_report_info() -> Info {
    #[cfg(target_os = "macos")]
    let os = std::process::Command::new("/usr/sbin/sysctl")
        .args(["-n", "kern.osproductversion", "hw.model"])
        .output()
        .ok()
        .map(|o| {
            format!(
                "macOS {}",
                String::from_utf8_lossy(&o.stdout)
                    .trim()
                    .replace('\n', ", ")
            )
        });
    #[cfg(not(target_os = "macos"))]
    let os = None;
    Info {
        version: publik::APP_VERSION,
        os,
    }
}

/// Must the main window open the page now? True once for each call.
#[tauri::command]
pub fn publik_report_asked() -> bool {
    ASKED.swap(false, SeqCst)
}

/// The person closed the page in its own window. The window only hides before the sign-in, so the text stays.
#[tauri::command]
pub fn publik_report_done(window: WebviewWindow) {
    if window.label() == LABEL {
        let _ = if SIGNED_IN.load(SeqCst) {
            window.destroy()
        } else {
            window.hide()
        };
    }
}

/// Opens the page: in the main window, or before the sign-in in a window of its own. On its own thread, because the
/// app can still be on its way to its first window.
pub fn open(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Some(window) = app.get_webview_window(LABEL) {
            if !SIGNED_IN.load(SeqCst) || window.is_visible().unwrap_or(false) {
                let _ = (window.unminimize(), window.show(), window.set_focus());
                let _ = window.eval("PublikReport.openReport()");
                return;
            }
        }
        if SIGNED_IN.load(SeqCst) {
            ASKED.store(true, SeqCst);
            if let Some(window) = app.get_webview_window("main") {
                let _ = (window.unminimize(), window.show(), window.set_focus());
            }
            let _ = app.emit("publik-report-open", ());
            return;
        }
        let built = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("index.html".into()))
            .initialization_script("window.__publikReportOnly = true")
            .title(BUTTON)
            .inner_size(480.0, 660.0)
            .min_inner_size(360.0, 480.0)
            .center()
            .build();
        if let Err(e) = built {
            eprintln!("publik: no report window: {e}");
        }
    });
}

/// The sign-in dialog's button. The dialog stops all input to other windows, so it comes back only when the report
/// window is closed, or when the sign-in is complete (`done`). Never call it on the main thread.
pub fn open_and_wait(app: &AppHandle, done: &AtomicBool) {
    open(app);
    let visible = || {
        app.get_webview_window(LABEL)
            .is_some_and(|w| w.is_visible().unwrap_or(false))
    };
    for _ in 0..100 {
        if visible() || done.load(SeqCst) {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    while visible() && !done.load(SeqCst) {
        std::thread::sleep(Duration::from_millis(100));
    }
}

/// Call it when the sign-in is complete, before the main window shows.
pub fn passed(app: &AppHandle) {
    SIGNED_IN.store(true, SeqCst);
    // A hidden report window would keep the app alive after its last window.
    if let Some(window) = app
        .get_webview_window(LABEL)
        .filter(|w| !w.is_visible().unwrap_or(true))
    {
        let _ = window.destroy();
    }
}

/// The red button of the report window before the sign-in hides it, so the text stays.
pub fn window_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        if window.label() == LABEL && !SIGNED_IN.load(SeqCst) {
            api.prevent_close();
            let _ = window.hide();
        }
    }
}

/// The entries in the Help menu and the Dock menu. Call it in `setup`, on the main thread.
pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    app.on_menu_event(|app, event| {
        if event.id() == MENU_ID {
            open(app)
        }
    });
    #[cfg(target_os = "macos")]
    {
        use tauri::menu::{Menu, MenuItem, Submenu, HELP_SUBMENU_ID};
        let menu = match app.menu() {
            Some(menu) => menu,
            None => Menu::default(app)?,
        };
        let item = MenuItem::with_id(app, MENU_ID, BUTTON, true, None::<&str>)?;
        match menu
            .get(HELP_SUBMENU_ID)
            .and_then(|help| help.as_submenu().cloned())
        {
            Some(help) => help.append(&item)?,
            None => menu.append(&Submenu::with_items(app, "Help", true, &[&item])?)?,
        }
        app.set_menu(menu)?;

        static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();
        let _ = APP.set(app.clone());
        if !crate::publik_dock::install(|| {
            if let Some(app) = APP.get() {
                open(app)
            }
        }) {
            eprintln!("publik: no Dock menu entry");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    /// Takes one call, gives back `answer`, and returns what arrived.
    fn one_call(answer: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/api/report", listener.local_addr().unwrap());
        let got = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_millis(500)))
                .unwrap();
            let (mut all, mut buf) = (Vec::new(), [0u8; 4096]);
            while let Ok(n @ 1..) = stream.read(&mut buf) {
                all.extend_from_slice(&buf[..n]);
            }
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}",
                answer.len()
            );
            String::from_utf8_lossy(&all).into_owned()
        });
        (url, got)
    }

    #[test]
    fn a_report_carries_the_fields_the_picture_and_the_key() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let report = || Report {
            description: "The button does nothing.".into(),
            email: "a@b.co".into(),
            screenshots: vec![STANDARD.encode("JPEG")],
        };
        let (url, got) = one_call(r#"{"ok":true,"statusPath":"/reports/1"}"#);
        let answer = rt
            .block_on(send(&url, Some("pk_test".into()), report()))
            .unwrap();
        assert_eq!(answer["ok"], true);
        let got = got.join().unwrap();
        assert!(got.starts_with("POST /api/report HTTP/1.1"));
        assert!(got.to_lowercase().contains("authorization: bearer pk_test"));
        for (name, value) in [
            ("appSlug", publik::APP_SLUG),
            ("surface", "in_app"),
            ("platform", std::env::consts::OS),
            ("appVersion", publik::APP_VERSION),
            ("description", "The button does nothing."),
            ("email", "a@b.co"),
        ] {
            assert!(
                got.contains(&format!("name=\"{name}\"\r\n\r\n{value}\r\n")),
                "{name}: {got}"
            );
        }
        assert!(got.contains("name=\"screenshots\"; filename=\"screenshot-1.jpg\"\r\nContent-Type: image/jpeg\r\n\r\nJPEG"));
        // Nobody answers: an error, so the page says that the report was not sent.
        assert!(rt
            .block_on(send("http://127.0.0.1:1/api/report", None, report()))
            .is_err());
    }
}
