//! NoxPad desktop backend (Tauri 2).
//!
//! Ports the Python helper server to native commands:
//!   * search_sounds        — Wikimedia Commons + MyInstants, cached
//!   * fetch_audio_proxy    — download audio ignoring browser CORS
//!   * set_always_on_top    — real "always on top" window
//!   * set_global_shortcuts — pad hotkeys that work while the game is focused
//!   * check_vbcable / ask_install_vbcable / install_vbcable

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine as _;
use once_cell::sync::Lazy;
use regex::Regex;
use scraper::{Html, Selector};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

const APP_UA: &str = "NoxPad/3.2 (https://github.com/boboooc/vibe-; NoxPad soundpad)";
const HTML_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
                       (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

const WIKIMEDIA_API: &str = "https://commons.wikimedia.org/w/api.php";
const MYINSTANTS_SEARCH: &str = "https://www.myinstants.com/en/search/";
const MYINSTANTS_INDEX: &str = "https://www.myinstants.com/en/index/";

const AUDIO_EXT: [&str; 9] = ["mp3", "ogg", "oga", "wav", "flac", "opus", "m4a", "aac", "webm"];

const REQUEST_TIMEOUT: Duration = Duration::from_secs(4);
const CACHE_TTL: Duration = Duration::from_secs(300);
const EMPTY_TTL: Duration = Duration::from_secs(20);
const MAX_AUDIO_BYTES: usize = 40 * 1024 * 1024;

static CLIENT: Lazy<reqwest::Client> = Lazy::new(|| {
    reqwest::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .user_agent(APP_UA)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
});

#[derive(Clone, Serialize)]
struct Sound {
    name: String,
    url: String,
    source: &'static str,
    mime: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    duration: Option<f64>,
}

#[derive(Clone)]
struct CacheEntry {
    at: Instant,
    ttl: Duration,
    items: Vec<Sound>,
}

static CACHE: Lazy<Mutex<HashMap<String, CacheEntry>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

fn cache_get(key: &str) -> Option<Vec<Sound>> {
    let mut cache = CACHE.lock().ok()?;
    match cache.get(key) {
        Some(entry) if entry.at.elapsed() < entry.ttl => Some(entry.items.clone()),
        Some(_) => {
            cache.remove(key);
            None
        }
        None => None,
    }
}

fn cache_set(key: &str, items: Vec<Sound>) {
    if let Ok(mut cache) = CACHE.lock() {
        let ttl = if items.is_empty() { EMPTY_TTL } else { CACHE_TTL };
        cache.insert(
            key.to_string(),
            CacheEntry {
                at: Instant::now(),
                ttl,
                items,
            },
        );
        if cache.len() > 300 {
            let stale: Vec<String> = cache.keys().take(80).cloned().collect();
            for k in stale {
                cache.remove(&k);
            }
        }
    }
}

fn shorten(text: &str, max: usize) -> String {
    text.trim().chars().take(max).collect()
}

fn slug_name(path: &str) -> String {
    let file = path.rsplit('/').next().unwrap_or(path);
    let base = file
        .strip_suffix(".mp3")
        .or_else(|| file.strip_suffix(".MP3"))
        .unwrap_or(file);
    let words: String = base
        .chars()
        .map(|c| if c == '-' || c == '_' { ' ' } else { c })
        .collect();
    let mut chars = words.trim().chars();
    match chars.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
        None => String::from("Sound"),
    }
}

/* --------------------------- Wikimedia --------------------------- */

async fn search_wikimedia(client: &reqwest::Client, query: &str) -> Vec<Sound> {
    let term = format!("{} filetype:audio", if query.is_empty() { "sound" } else { query });
    let response = match client
        .get(WIKIMEDIA_API)
        .query(&[
            ("action", "query"),
            ("format", "json"),
            ("generator", "search"),
            ("gsrsearch", term.as_str()),
            ("gsrnamespace", "6"),
            ("gsrlimit", "40"),
            ("prop", "imageinfo"),
            ("iiprop", "url|size|mime|extmetadata"),
        ])
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };

    let data: Value = match response.json().await {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };

    let mut out: Vec<Sound> = Vec::new();
    let pages = data
        .get("query")
        .and_then(|q| q.get("pages"))
        .and_then(|p| p.as_object());

    if let Some(pages) = pages {
        for page in pages.values() {
            let info = match page.get("imageinfo").and_then(|i| i.get(0)) {
                Some(info) => info,
                None => continue,
            };

            let raw_url = info.get("url").and_then(|u| u.as_str()).unwrap_or("");
            if raw_url.is_empty() {
                continue;
            }
            // Commons appends ?utm_source=… — cut it before reading the extension.
            let url = raw_url.split('?').next().unwrap_or(raw_url).to_string();
            let ext = url.rsplit('.').next().unwrap_or("").to_lowercase();
            if !AUDIO_EXT.contains(&ext.as_str()) {
                continue;
            }

            let mime = info
                .get("mime")
                .and_then(|m| m.as_str())
                .unwrap_or("audio/ogg")
                .to_string();

            let title = page.get("title").and_then(|t| t.as_str()).unwrap_or("");
            let file = title.split(':').nth(1).unwrap_or(title);
            let stem = file.rsplit_once('.').map(|(s, _)| s).unwrap_or(file);

            let duration = info.get("duration").and_then(|d| d.as_f64()).or_else(|| {
                info.get("extmetadata")
                    .and_then(|m| m.get("Duration"))
                    .and_then(|d| d.get("value"))
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse::<f64>().ok())
            });

            out.push(Sound {
                name: shorten(&stem.replace('_', " "), 80),
                url,
                source: "wikimedia",
                mime,
                duration,
            });
        }
    }

    // Soundboard friendly: drop long tracks, shortest first.
    out.retain(|s| s.duration.map(|d| d <= 60.0).unwrap_or(true));
    out.sort_by(|a, b| {
        a.duration
            .unwrap_or(999.0)
            .partial_cmp(&b.duration.unwrap_or(999.0))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    out.truncate(25);
    out
}

/* --------------------------- MyInstants -------------------------- */

fn sound_from_path(path: &str, name: Option<String>) -> Sound {
    let usable = name
        .map(|n| n.trim().to_string())
        .filter(|n| !n.is_empty() && !n.to_lowercase().starts_with("loader-"));

    Sound {
        name: shorten(&usable.unwrap_or_else(|| slug_name(path)), 80),
        url: format!("https://www.myinstants.com{}", path),
        source: "myinstants",
        mime: String::from("audio/mpeg"),
        duration: None,
    }
}

fn parse_myinstants(html: &str) -> Vec<Sound> {
    let mut out: Vec<Sound> = Vec::new();
    let mut seen: Vec<String> = Vec::new();
    let path_re = match Regex::new(r#"/media/sounds/[^'"\s>\\]+\.mp3"#) {
        Ok(re) => re,
        Err(_) => return out,
    };

    if let (Ok(cards), Ok(links), Ok(buttons)) = (
        Selector::parse("div.instant"),
        Selector::parse("a.instant-link"),
        Selector::parse("[onclick]"),
    ) {
        let doc = Html::parse_document(html);
        for card in doc.select(&cards) {
            let onclick = card
                .select(&buttons)
                .next()
                .and_then(|b| b.value().attr("onclick"))
                .map(str::to_string);
            let path = match onclick
                .as_deref()
                .and_then(|o| path_re.find(o).map(|m| m.as_str().to_string()))
            {
                Some(p) => p,
                None => continue,
            };
            if seen.iter().any(|p| p == &path) {
                continue;
            }
            seen.push(path.clone());
            let name = card
                .select(&links)
                .next()
                .map(|a| a.text().collect::<String>());
            out.push(sound_from_path(&path, name));
        }
    }

    if out.is_empty() {
        // Fallback for markup changes: raw play(...) calls + link texts.
        if let Ok(pair_re) = Regex::new(
            r#"play\(\s*['"](/media/sounds/[^'"]+\.mp3)['"]\s*,\s*['"]([^'"]*)['"]"#,
        ) {
            let link_re = Regex::new(r#"(?is)instant-link[^>]*>\s*([^<]+?)\s*<"#).ok();
            let names: Vec<String> = link_re
                .as_ref()
                .map(|re| {
                    re.captures_iter(html)
                        .map(|c| c[1].trim().to_string())
                        .collect()
                })
                .unwrap_or_default();

            for (index, caps) in pair_re.captures_iter(html).enumerate() {
                let path = caps[1].to_string();
                if seen.iter().any(|p| p == &path) {
                    continue;
                }
                seen.push(path.clone());
                let inline = caps[2].trim().to_string();
                let name = if inline.is_empty() || inline.to_lowercase().starts_with("loader-") {
                    names.get(index).cloned()
                } else {
                    Some(inline)
                };
                out.push(sound_from_path(&path, name));
            }
        }
    }

    out.truncate(25);
    out
}

async fn search_myinstants(client: &reqwest::Client, query: &str) -> Vec<Sound> {
    let url = if query.trim().is_empty() {
        String::from(MYINSTANTS_INDEX)
    } else {
        match reqwest::Url::parse_with_params(MYINSTANTS_SEARCH, &[("name", query)]) {
            Ok(u) => u.to_string(),
            Err(_) => return Vec::new(),
        }
    };

    let response = match client
        .get(url)
        .header(reqwest::header::USER_AGENT, HTML_UA)
        .header(reqwest::header::ACCEPT_LANGUAGE, "en-US,en;q=0.8")
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };

    match response.text().await {
        Ok(html) => parse_myinstants(&html),
        Err(_) => Vec::new(),
    }
}

/* ---------------------------- commands --------------------------- */

fn payload(query: &str, source: &str, items: &[Sound]) -> Value {
    json!({
        "ok": true,
        "q": query,
        "source": source,
        "count": items.len(),
        "results": items,
    })
}

#[tauri::command]
async fn search_sounds(query: String, source: String) -> Result<Value, String> {
    let q = shorten(&query, 80);
    let src = match source.as_str() {
        "myinstants" => "myinstants",
        "wikimedia" => "wikimedia",
        _ => "all",
    };
    let key = format!("{}|{}", src, q.to_lowercase());

    if let Some(cached) = cache_get(&key) {
        return Ok(payload(&q, src, &cached));
    }

    let client = CLIENT.clone();
    let items: Vec<Sound> = match src {
        "wikimedia" => search_wikimedia(&client, &q).await,
        "myinstants" => search_myinstants(&client, &q).await,
        _ => {
            let (wiki, mi) =
                tokio::join!(search_wikimedia(&client, &q), search_myinstants(&client, &q));
            let mut merged: Vec<Sound> = Vec::with_capacity(wiki.len() + mi.len());
            let mut wiki = wiki.into_iter();
            let mut mi = mi.into_iter();
            loop {
                let a = wiki.next();
                let b = mi.next();
                if a.is_none() && b.is_none() {
                    break;
                }
                if let Some(item) = a {
                    merged.push(item);
                }
                if let Some(item) = b {
                    merged.push(item);
                }
            }
            merged
        }
    };

    let mut items = items;
    items.truncate(40);
    cache_set(&key, items.clone());

    Ok(payload(&q, src, &items))
}

/// Downloads audio through Rust (no CORS) and returns base64 for the webview.
#[tauri::command]
async fn fetch_audio_proxy(url: String) -> Result<String, String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err(String::from("bad url"));
    }

    let response = CLIENT
        .get(&url)
        .timeout(Duration::from_secs(25))
        .header(reqwest::header::USER_AGENT, HTML_UA)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !response.status().is_success() {
        return Err(format!("http {}", response.status()));
    }

    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() > MAX_AUDIO_BYTES {
        return Err(String::from("file too large"));
    }

    Ok(B64.encode(bytes))
}

#[tauri::command]
fn set_always_on_top(app: AppHandle, value: bool) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| String::from("main window not found"))?;
    window.set_always_on_top(value).map_err(|e| e.to_string())
}

/// Registers pad hotkeys globally: they fire even when NoxPad is in the background.
#[tauri::command]
fn set_global_shortcuts(app: AppHandle, keys: Vec<String>) -> Result<usize, String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

    let shortcuts = app.global_shortcut();
    shortcuts.unregister_all().map_err(|e| e.to_string())?;

    let mut registered = 0usize;
    for raw in keys {
        let raw = raw.trim().to_string();
        if raw.is_empty() {
            continue;
        }
        let shortcut: Shortcut = match raw.parse() {
            Ok(sc) => sc,
            Err(_) => continue,
        };
        let label = raw.clone();
        let handle = app.clone();
        let ok = shortcuts
            .on_shortcut(shortcut, move |_app, _shortcut, event| {
                if event.state == ShortcutState::Pressed {
                    let _ = handle.emit("noxpad-global-hotkey", label.clone());
                }
            })
            .is_ok();
        if ok {
            registered += 1;
        }
    }

    Ok(registered)
}

/* ---------------------------- VB-Cable --------------------------- */

#[cfg(windows)]
fn run_powershell(script: &str) -> std::io::Result<std::process::Output> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
}

#[cfg(windows)]
fn vbcable_present() -> bool {
    let script = "if (Get-CimInstance Win32_SoundDevice -ErrorAction SilentlyContinue | \
                  Where-Object { $_.Name -match 'CABLE' }) { 'yes' } else { 'no' }";
    match run_powershell(script) {
        Ok(out) => String::from_utf8_lossy(&out.stdout).to_lowercase().contains("yes"),
        Err(_) => false,
    }
}

#[cfg(not(windows))]
fn vbcable_present() -> bool {
    false
}

#[tauri::command]
async fn check_vbcable() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(vbcable_present)
        .await
        .map_err(|e| e.to_string())
}

fn run_vbcable_installer() -> Result<(), String> {
    #[cfg(windows)]
    {
        let script = r#"
$ProgressPreference = 'SilentlyContinue'
$zip = Join-Path $env:TEMP 'VBCABLE.zip'
$dir = Join-Path $env:TEMP 'VBCABLE'
$urls = @(
  'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip',
  'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack43.zip'
)
$ok = $false
foreach ($u in $urls) {
  try { Invoke-WebRequest $u -OutFile $zip -UseBasicParsing; $ok = $true; break } catch {}
}
if (-not $ok) { exit 1 }
try { Expand-Archive -Force $zip $dir } catch { exit 2 }
$exe = Join-Path $dir 'VBCABLE_Setup_x64.exe'
if (-not (Test-Path $exe)) { exit 2 }
Start-Process -Verb RunAs -FilePath $exe
exit 0
"#;
        match run_powershell(script) {
            Ok(out) if out.status.success() => Ok(()),
            Ok(out) => Err(format!(
                "installer failed (exit {})",
                out.status.code().unwrap_or(-1)
            )),
            Err(e) => Err(e.to_string()),
        }
    }
    #[cfg(not(windows))]
    {
        Err(String::from("VB-Cable is Windows-only"))
    }
}

#[tauri::command]
async fn install_vbcable() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(run_vbcable_installer)
        .await
        .map_err(|e| e.to_string())?
}

/// Native Yes/No prompt; installs on Yes. Returns "installed" | "declined".
#[tauri::command]
async fn ask_install_vbcable(app: AppHandle) -> Result<String, String> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

    let handle = app.clone();
    let confirmed = tauri::async_runtime::spawn_blocking(move || {
        handle
            .dialog()
            .message(
                "Установить бесплатный драйвер VB-Cable, чтобы транслировать звуки NoxPad \
                 в микрофон (Discord, игры)?",
            )
            .title("NoxPad")
            .buttons(MessageDialogButtons::YesNo)
            .blocking_show()
    })
    .await
    .map_err(|e| e.to_string())?;

    if !confirmed {
        return Ok(String::from("declined"));
    }

    install_vbcable().await?;
    Ok(String::from("installed"))
}

/* ----------------------------- app ------------------------------- */

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            use tauri::menu::{Menu, MenuItem};
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

            let show = MenuItem::with_id(app, "show", "Открыть NoxPad", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;

            let mut tray = TrayIconBuilder::with_id("noxpad-tray")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .tooltip("NoxPad")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(window) = tray.app_handle().get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray = tray.icon(icon);
            }
            tray.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps the soundboard alive in the tray.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            search_sounds,
            fetch_audio_proxy,
            set_always_on_top,
            set_global_shortcuts,
            check_vbcable,
            ask_install_vbcable,
            install_vbcable
        ])
        .run(tauri::generate_context!())
        .expect("error while running NoxPad");
}