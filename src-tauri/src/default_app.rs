//! Whether Quire opens PDFs by default, and making it so.
//! `make` returns before the change is certain, so callers check `is_default` afterwards.

#[tauri::command]
pub fn is_default_app() -> bool {
    os::is_default()
}

#[tauri::command]
pub fn make_default_app() -> Result<(), String> {
    os::make_default()
}

#[cfg(target_os = "linux")]
mod os {
    use gio::{prelude::*, AppInfo, AppInfoCreateFlags};

    const PDF: &str = "application/pdf";

    /// An AppImage runs from a temporary mount, so it is known by the path of its file.
    fn appimage() -> Option<String> {
        std::env::var("APPIMAGE").ok()
    }

    fn is_quire(app: &AppInfo) -> bool {
        match appimage() {
            Some(path) => app.commandline().is_some_and(|c| {
                let command = c.to_string_lossy();
                command.contains(&path) || command.contains(&quote(&path))
            }),
            None => {
                let name = |p: std::path::PathBuf| p.file_name().map(|n| n.to_owned());
                let own = std::env::current_exe().ok().and_then(name);
                own.is_some() && app.executable().and_then(name) == own
            }
        }
    }

    pub fn is_default() -> bool {
        AppInfo::default_for_type(PDF, false).is_some_and(|app| is_quire(&app))
    }

    pub fn make_default() -> Result<(), String> {
        let app = match (AppInfo::all().into_iter().find(is_quire), appimage()) {
            (Some(app), _) => app,
            // Nothing installs an AppImage, so GIO writes a launcher entry for it.
            (None, Some(path)) => AppInfo::create_from_commandline(quote(&path), Some("Quire"), AppInfoCreateFlags::NONE)
                .map_err(|e| e.to_string())?,
            (None, None) => return Err("Quire isn't installed".into()),
        };
        app.set_as_default_for_type(PDF).map_err(|e| e.to_string())
    }

    /// Quotes a path for the Exec key of a desktop entry.
    fn quote(path: &str) -> String {
        let mut quoted = String::from('"');
        for c in path.chars() {
            match c {
                '"' | '`' | '$' | '\\' => quoted.extend(['\\', c]),
                '%' => quoted.push_str("%%"),
                _ => quoted.push(c),
            }
        }
        quoted + "\""
    }
}

#[cfg(target_os = "macos")]
mod os {
    use core_foundation::base::{OSStatus, TCFType};
    use core_foundation::string::{CFString, CFStringRef};

    const PDF: &str = "com.adobe.pdf";
    const QUIRE: &str = "app.quire.viewer"; // `identifier` in tauri.conf.json
    const ALL_ROLES: u32 = u32::MAX;

    // Deprecated, but NSWorkspace's replacement needs macOS 12.
    #[link(name = "CoreServices", kind = "framework")]
    extern "C" {
        fn LSCopyDefaultRoleHandlerForContentType(content_type: CFStringRef, role: u32) -> CFStringRef;
        fn LSSetDefaultRoleHandlerForContentType(content_type: CFStringRef, role: u32, bundle_id: CFStringRef) -> OSStatus;
    }

    pub fn is_default() -> bool {
        let pdf = CFString::new(PDF);
        // SAFETY: `pdf` outlives the call, and a non-null result is ours to release.
        unsafe {
            let id = LSCopyDefaultRoleHandlerForContentType(pdf.as_concrete_TypeRef(), ALL_ROLES);
            !id.is_null() && CFString::wrap_under_create_rule(id).to_string().eq_ignore_ascii_case(QUIRE)
        }
    }

    pub fn make_default() -> Result<(), String> {
        let (pdf, quire) = (CFString::new(PDF), CFString::new(QUIRE));
        // SAFETY: both strings outlive the call.
        let status = unsafe {
            LSSetDefaultRoleHandlerForContentType(pdf.as_concrete_TypeRef(), ALL_ROLES, quire.as_concrete_TypeRef())
        };
        if status == 0 { Ok(()) } else { Err(format!("Launch Services error {status}")) }
    }
}

/// Windows lets only the user change a default. Quire registers itself as a choice, then
/// opens its own page in Settings.
#[cfg(target_os = "windows")]
mod os {
    use windows_registry::CURRENT_USER;
    use windows_sys::{w, Win32::UI::Shell};

    pub fn is_default() -> bool {
        let mut path = [0u16; 1024];
        let mut len = path.len() as u32;
        // SAFETY: `len` is the size of `path`, and the strings are null-terminated.
        let status = unsafe {
            Shell::AssocQueryStringW(
                Shell::ASSOCF_INIT_IGNOREUNKNOWN,
                Shell::ASSOCSTR_EXECUTABLE,
                w!(".pdf"),
                w!("open"),
                path.as_mut_ptr(),
                &mut len,
            )
        };
        if status != 0 {
            return false;
        }
        let end = path.iter().position(|&c| c == 0).unwrap_or(path.len());
        let handler = String::from_utf16_lossy(&path[..end]);
        std::env::current_exe().is_ok_and(|exe| exe.to_string_lossy().eq_ignore_ascii_case(&handler))
    }

    pub fn make_default() -> Result<(), String> {
        register().map_err(|e| e.to_string())?;
        tauri_plugin_opener::open_url("ms-settings:defaultapps?registeredAppUser=Quire", None::<&str>).map_err(|e| e.to_string())
    }

    fn register() -> windows_registry::Result<()> {
        let exe = std::env::current_exe().unwrap_or_default();
        let exe = exe.display();
        let set = |key: &str, name: &str, value: &str| CURRENT_USER.create(key)?.set_string(name, value);
        set(r"Software\Classes\Quire.pdf", "", "PDF document")?;
        set(r"Software\Classes\Quire.pdf\DefaultIcon", "", &format!("{exe},0"))?;
        set(r"Software\Classes\Quire.pdf\shell\open\command", "", &format!("\"{exe}\" \"%1\""))?;
        set(r"Software\Quire\Capabilities", "ApplicationName", "Quire")?;
        set(r"Software\Quire\Capabilities", "ApplicationDescription", "A quiet, lightweight PDF viewer")?;
        set(r"Software\Quire\Capabilities\FileAssociations", ".pdf", "Quire.pdf")?;
        set(r"Software\RegisteredApplications", "Quire", r"Software\Quire\Capabilities")?;
        // SAFETY: this event takes no items.
        unsafe { Shell::SHChangeNotify(Shell::SHCNE_ASSOCCHANGED as i32, Shell::SHCNF_IDLIST, std::ptr::null(), std::ptr::null()) };
        Ok(())
    }
}
