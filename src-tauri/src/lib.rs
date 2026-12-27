mod app;
mod commands;
mod harness;
mod library;
mod pricing;
mod publik;
#[cfg(target_os = "macos")]
mod publik_dock;
mod publik_gate;
mod publik_report;
mod runner;
mod store;
pub mod updates;
mod validate;
mod vault;

use app::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_env("hickeyfield_LOG")
                .unwrap_or_else(|_| "info".into()),
        )
        .init();

    // Updater test hook (PUBLIK_UPDATE_SELF_TEST): no window, no gate; see updates.rs.
    let update_self_test = updates::self_test_mode();

    let builder = updates::plugins(
        tauri::Builder::default()
            .plugin(tauri_plugin_shell::init())
            .plugin(tauri_plugin_dialog::init())
            .plugin(tauri_plugin_opener::init()),
    );
    // The default macOS menu plus "Check for Updates…".
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(updates::app_menu)
        .on_menu_event(updates::on_menu_event);
    builder
        .on_window_event(publik_report::window_event)
        .setup(move |app| {
            // The updater's test hook only: no gate, no window, one JSON line, then exit.
            if let Some(mode) = update_self_test {
                updates::run_self_test(app.handle(), mode);
                return Ok(());
            }

            // Sign in with publik, before the main window is shown: the window in
            // tauri.conf.json starts hidden, and the gate thread shows it once the
            // person is signed in. Usage counting starts there too.
            publik_report::setup(app.handle())?;
            publik_gate::run(app.handle().clone());

            // Update checks do not wait for the gate (it runs on its own thread), so a gate
            // bug can be fixed by an update. The first check runs 10 s after launch.
            updates::start(app.handle());

            let state = AppState::init(app.handle()).map_err(std::io::Error::other)?;

            // On the CSP in tauri.conf.json, which cannot carry a comment of
            // its own: `img-src`/`media-src` include `https:` because there is
            // a real window between a job completing and its file finishing
            // downloading, and the provider's own URL is the only thing that
            // exists during it. Without that, the window renders as a broken
            // card in a release build while working perfectly in dev — the dev
            // server sends no CSP at all — which is the worst kind of split.
            // Nothing else is widened: `script-src` and `connect-src` stay on
            // 'self', so this buys a visible result and grants no new reach.

            // Let the webview load files out of the library, and nothing else.
            //
            // `assetProtocol.scope` in tauri.conf.json is a static list, and the
            // library root is chosen at runtime — so it was left empty, which
            // does not mean "allow all", it means **allow nothing**. Every
            // `asset://` URL was blocked and every finished generation rendered
            // as a blank card next to a perfectly good file on disk.
            //
            // Granting the real root here is both narrower than any glob we
            // could have written and correct when the user moves it.
            let root = state.library.root().to_path_buf();
            if let Err(e) = std::fs::create_dir_all(&root) {
                tracing::warn!("could not create the library at {}: {e}", root.display());
            }
            app.asset_protocol_scope().allow_directory(&root, true)?;
            tracing::info!("library: {}", root.display());

            // Anything the last session left running is picked back up here.
            // This is the payoff for keeping job state in Rust rather than in
            // the webview: quitting mid-generation costs the user nothing.
            state.resume();
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::key_states,
            commands::set_key,
            commands::configured_providers,
            commands::local_endpoints,
            commands::is_ready,
            commands::provider_info,
            commands::validate_key,
            commands::import_env,
            commands::list_models,
            commands::list_use_cases,
            commands::models_for_use_case,
            commands::model_capabilities,
            commands::list_presets,
            commands::estimate_cost,
            commands::price_status,
            commands::submit_job,
            commands::list_jobs,
            commands::cancel_job,
            commands::delete_job,
            commands::reveal_result,
            commands::allow_media_preview,
            commands::watching_jobs,
            commands::library_root,
            commands::publik_choice,
            commands::publik_set_choice,
            publik_report::publik_report,
            publik_report::publik_report_info,
            publik_report::publik_report_asked,
            publik_report::publik_report_done,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Hickeyfield");
}
