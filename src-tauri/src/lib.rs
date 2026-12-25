mod default_app;
mod updates;

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Url};
use tauri_plugin_fs::FsExt;

/// PDF paths the OS asked us to open that the frontend hasn't taken yet.
/// Queuing (rather than putting paths in the event) means files passed at
/// launch aren't lost before the page has registered its listener.
#[derive(Default)]
struct Pending(Mutex<Vec<String>>);

#[tauri::command]
fn take_opened_files(pending: tauri::State<Pending>) -> Vec<String> {
    std::mem::take(&mut *pending.0.lock().unwrap())
}

/// Reopens Quire after an update has replaced it.
#[tauri::command]
fn restart(app: AppHandle) {
    app.request_restart();
}

fn queue(app: &AppHandle, paths: Vec<PathBuf>) {
    let paths: Vec<PathBuf> = paths
        .into_iter()
        .filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf")))
        .collect();
    if paths.is_empty() {
        return;
    }
    // Let the frontend read exactly these files, and nothing else on disk.
    let scope = app.fs_scope();
    {
        let state = app.state::<Pending>();
        let mut pending = state.0.lock().unwrap();
        for p in paths {
            let _ = scope.allow_file(&p);
            pending.push(p.to_string_lossy().into_owned());
        }
    }
    let _ = app.emit("open-files", ());
}

/// Windows and Linux pass files as arguments: plain paths, or file:// URIs from some launchers.
fn argv_paths(args: &[String], cwd: &Path) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .filter_map(|a| match Url::parse(a) {
            Ok(u) if u.scheme() == "file" => u.to_file_path().ok(),
            _ => Some(cwd.join(a)),
        })
        .collect()
}

fn focus(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Without a usable GPU, WebKitGTK paints through emulated OpenGL and takes about
/// 10 seconds to show a page. Painting on the CPU takes 3 to 4.
#[cfg(target_os = "linux")]
fn paint_on_cpu_without_gpu() {
    const FLAG: &str = "WEBKIT_SKIA_ENABLE_CPU_RENDERING";
    let has_gpu = std::fs::read_dir("/dev/dri").is_ok_and(|dir| {
        dir.flatten()
            .filter(|e| e.file_name().to_string_lossy().starts_with("renderD"))
            .any(|e| std::fs::OpenOptions::new().read(true).write(true).open(e.path()).is_ok())
    });
    if !has_gpu && std::env::var_os(FLAG).is_none() {
        std::env::set_var(FLAG, "1");
    }
}

/// The standard menu, except that Quit closes the window first, so edits can be saved.
/// macOS's own Quit ends the app at once.
#[cfg(target_os = "macos")]
fn menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem};
    let menu = Menu::default(app)?;
    if let Some(quire) = menu.items()?.first().and_then(|i| i.as_submenu()) {
        if let Some(last) = quire.items()?.len().checked_sub(1) {
            quire.remove_at(last)?;
        }
        quire.append(&MenuItem::with_id(app, "quit", "Quit Quire", true, Some("Cmd+Q"))?)?;
    }
    Ok(menu)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    paint_on_cpu_without_gpu();
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu).on_menu_event(|app, event| {
        if event.id() == "quit" {
            match app.get_webview_window("main") {
                Some(w) => drop(w.close()),
                None => app.exit(0),
            }
        }
    });
    builder
        // Must be first: a second launch forwards its files here and exits.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            queue(app, argv_paths(&argv, Path::new(&cwd)));
            focus(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        // Files opened once stay readable, so recents reopen without asking.
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Pending::default())
        .invoke_handler(tauri::generate_handler![
            take_opened_files,
            restart,
            updates::check_for_update,
            default_app::is_default_app,
            default_app::make_default_app
        ])
        .setup(|app| {
            let cwd = std::env::current_dir().unwrap_or_default();
            let args: Vec<String> = std::env::args().collect();
            queue(app.handle(), argv_paths(&args, &cwd));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while starting Quire")
        .run(|app, event| {
            // macOS delivers files (Finder "Open With", double-click) as an event, not argv.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                queue(app, urls.into_iter().filter_map(|u| u.to_file_path().ok()).collect());
                focus(app);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
