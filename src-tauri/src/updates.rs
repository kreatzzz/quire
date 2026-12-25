use serde::Serialize;
use serde_json::{json, Value};
use std::{error::Error as _, time::Duration};
use tauri::{Manager, Webview};
use tauri_plugin_updater::{Error, UpdaterExt};

/// Why a check failed: `kind` picks the sentence people read, `detail` is the cause as reported.
#[derive(Debug, Serialize)]
pub struct Problem {
    kind: &'static str,
    detail: String,
}

impl From<Error> for Problem {
    fn from(e: Error) -> Self {
        // The updater's message says only that the request failed. The reason is in its sources.
        let mut causes = vec![e.to_string()];
        let mut source = e.source();
        while let Some(s) = source {
            causes.push(s.to_string());
            source = s.source();
        }
        causes.dedup();
        let detail = causes.join(": ");
        let kind = match &e {
            Error::Reqwest(r) if r.is_timeout() => "timeout",
            Error::Reqwest(_) if detail.contains("certificate") => "certificate",
            Error::Reqwest(r) if r.is_connect() => "connection",
            _ => "other",
        };
        Self { kind, detail }
    }
}

/// The updater plugin's own `check`, except that a failure keeps its cause.
/// Returns what the plugin's `Update` class is made from.
#[tauri::command]
pub async fn check_for_update(webview: Webview) -> Result<Option<Value>, Problem> {
    let updater = webview
        .updater_builder()
        .timeout(Duration::from_secs(20))
        .build()?;
    Ok(updater.check().await?.map(|update| {
        json!({
            "currentVersion": update.current_version,
            "version": update.version,
            "body": update.body,
            "rawJson": update.raw_json,
            "rid": webview.resources_table().add(update),
        })
    }))
}
