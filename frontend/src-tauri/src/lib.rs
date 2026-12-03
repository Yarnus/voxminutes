use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex as StdMutex;
use tauri::Manager;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

// Performance optimization: Conditional logging macros for hot paths
#[cfg(debug_assertions)]
macro_rules! perf_debug {
    ($($arg:tt)*) => {
        log::debug!($($arg)*)
    };
}

#[cfg(not(debug_assertions))]
macro_rules! perf_debug {
    ($($arg:tt)*) => {};
}

#[cfg(debug_assertions)]
macro_rules! perf_trace {
    ($($arg:tt)*) => {
        log::trace!($($arg)*)
    };
}

#[cfg(not(debug_assertions))]
macro_rules! perf_trace {
    ($($arg:tt)*) => {};
}

// Make these macros available to other modules
pub(crate) use perf_debug;
pub(crate) use perf_trace;

// ── Feature flags ──────────────────────────────────────────────────────────────
// Set to true to re-enable hidden models in UI and engine.
pub const FEATURE_SENSEVOICE_ENABLED: bool = true;
pub const FEATURE_XASR_960MS_ENABLED: bool = false;

pub mod api;
pub mod audio;
pub mod config;
pub mod database;
pub mod diagnostics;
pub mod floating_ball;
pub mod llama_sidecar;
pub mod migration;
pub mod model_download;
pub mod notifications;
pub mod print_window;
mod sherpa_onnx_engine;
pub mod state;
pub mod subtitle_overlay;
pub mod summary;
pub mod task_session;
pub mod translation;
pub mod tray;
mod tts;

pub mod bundle_paths;
pub mod utils;
#[cfg(target_os = "windows")]
pub mod win_job_object;
pub mod win_short_path;

use audio::{list_audio_devices, trigger_audio_permission, AudioDevice};
use log::{error as log_error, info as log_info, warn as log_warn};
use notifications::commands::NotificationManagerState;
use std::sync::Arc;
use tauri::{AppHandle, Runtime};
use tokio::sync::RwLock;

static RECORDING_FLAG: AtomicBool = AtomicBool::new(false);

/// Receive log messages from the frontend webview and forward them to the
/// unified Rust logger. This makes browser-side errors/info available in the
/// single application log file for post-mortem debugging.
#[tauri::command]
fn frontend_log(level: String, message: String, file: Option<String>, line: Option<u32>) {
    let location = match (file, line) {
        (Some(f), Some(l)) => format!("[{}:{}] ", f, l),
        (Some(f), None) => format!("[{}] ", f),
        _ => String::new(),
    };
    let full = format!("{}{}", location, message);
    match level.to_lowercase().as_str() {
        "trace" => log::trace!("{}", full),
        "debug" => log::debug!("{}", full),
        "warn" => log::warn!("{}", full),
        "error" => log::error!("{}", full),
        _ => log::info!("{}", full),
    }
}

#[tauri::command]
fn get_audio_processing_flags() -> serde_json::Value {
    serde_json::json!({
        "agc": audio::is_agc_enabled(),
        "rnnoise": audio::is_rnnoise_enabled(),
        "ebu": audio::is_ebu_enabled(),
    })
}

#[tauri::command]
fn set_audio_processing_flags(agc: Option<bool>, rnnoise: Option<bool>, ebu: Option<bool>) {
    if let Some(v) = agc {
        audio::AGC_ENABLED.store(v, Ordering::Relaxed);
        log_info!("Audio processing flag: AGC = {}", v);
    }
    if let Some(v) = rnnoise {
        audio::RNNOISE_APPLY_ENABLED.store(v, Ordering::Relaxed);
        log_info!("Audio processing flag: RNNoise = {}", v);
    }
    if let Some(v) = ebu {
        audio::EBU_R128_ENABLED.store(v, Ordering::Relaxed);
        log_info!("Audio processing flag: EBU R128 = {}", v);
    }
}

// MVP: the Python backend is no longer started (all data APIs are served
// natively by `api::api` from SQLite).

// Global ASR language preference (default "auto" for automatic detection)
static LANGUAGE_PREFERENCE: std::sync::LazyLock<StdMutex<String>> =
    std::sync::LazyLock::new(|| StdMutex::new("auto".to_string()));

#[derive(Debug, Deserialize)]
struct RecordingArgs {
    save_path: String,
}

#[derive(Debug, Serialize, Clone)]
struct TranscriptionStatus {
    chunks_in_queue: usize,
    is_processing: bool,
    last_activity_ms: u64,
}

#[tauri::command]
async fn start_recording<R: Runtime>(
    app: AppHandle<R>,
    mic_device_name: Option<String>,
    system_device_name: Option<String>,
    meeting_name: Option<String>,
) -> Result<(), String> {
    log_info!("🔥 CALLED start_recording with meeting: {:?}", meeting_name);
    log_info!(
        "📋 Backend received parameters - mic: {:?}, system: {:?}, meeting: {:?}",
        mic_device_name,
        system_device_name,
        meeting_name
    );

    if is_recording().await {
        return Err("Recording already in progress".to_string());
    }

    // Route to the correct function: if no devices specified, use defaults
    let recording_result = match (mic_device_name.clone(), system_device_name.clone()) {
        (None, None) => {
            log_info!("No devices specified, starting with system defaults");
            audio::recording_commands::start_recording_with_meeting_name(
                app.clone(),
                meeting_name.clone(),
            )
            .await
        }
        _ => {
            audio::recording_commands::start_recording_with_devices_and_meeting(
                app.clone(),
                mic_device_name,
                system_device_name,
                meeting_name.clone(),
            )
            .await
        }
    };

    match recording_result {
        Ok(_) => {
            RECORDING_FLAG.store(true, Ordering::SeqCst);
            tray::update_tray_menu(&app);

            log_info!("Recording started successfully");

            let notification_manager_state = app.state::<NotificationManagerState<R>>();
            if let Err(e) = notifications::commands::show_recording_started_notification(
                &app,
                &notification_manager_state,
                meeting_name.clone(),
            )
            .await
            {
                log_error!("Failed to show recording started notification: {}", e);
            } else {
                log_info!("Successfully showed recording started notification");
            }

            Ok(())
        }
        Err(e) => {
            log_error!("Failed to start audio recording: {}", e);
            Err(format!("Failed to start recording: {}", e))
        }
    }
}

/// 录音中热切换本地流式 ASR 引擎（X-ASR；前端先持久化新选择，再调本命令）。
#[tauri::command]
async fn switch_asr_model<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    log_info!("🔀 CALLED switch_asr_model");
    audio::recording_commands::switch_streaming_asr_model(app).await
}

#[tauri::command]
async fn stop_recording<R: Runtime>(app: AppHandle<R>, args: RecordingArgs) -> Result<(), String> {
    log_info!("Attempting to stop recording...");

    if !audio::recording_commands::is_recording().await {
        log_info!("Recording is already stopped");
        return Ok(());
    }

    match audio::recording_commands::stop_recording(
        app.clone(),
        audio::recording_commands::RecordingArgs {
            save_path: args.save_path.clone(),
        },
    )
    .await
    {
        Ok(_) => {
            RECORDING_FLAG.store(false, Ordering::SeqCst);
            tray::update_tray_menu(&app);
            subtitle_overlay::clear_subtitle_segments_internal();

            // 仅当调用方真的给了「可写路径」时才补建父目录。
            //
            // 前端正常路径（应用内部落盘）不需要这个参数，新前端传空串；
            // 历史版本传的是 POSIX 占位符 "/dev/null" —— 它在 Windows 上没有盘符，
            // 属于「驱动器相对路径」，parent() 会得到 `\dev`，于是每次停止录音都会在
            // 盘根创建出多余的 C:\dev 目录；盘根不可写（受管终端/只读盘）时还会让
            // **已经成功结束的停止录音**返回 Err，前端弹出假的「停止录音失败」。
            // 占位符与无盘符的根相对路径一律跳过（macOS 上 /dev 恰好存在，所以这个
            // bug 在本机开发时完全看不出来）。
            let save_path = args.save_path.trim();
            let placeholder = save_path.is_empty()
                || save_path == "/dev/null"
                || save_path.eq_ignore_ascii_case("nul");
            if !placeholder {
                if let Some(parent) = std::path::Path::new(save_path).parent() {
                    #[cfg(target_os = "windows")]
                    let creatable = parent.is_absolute();
                    #[cfg(not(target_os = "windows"))]
                    let creatable = true;
                    if creatable && !parent.as_os_str().is_empty() && !parent.exists() {
                        log_info!("Creating directory: {:?}", parent);
                        if let Err(e) = std::fs::create_dir_all(parent) {
                            let err_msg = format!("Failed to create save directory: {}", e);
                            log_error!("{}", err_msg);
                            return Err(err_msg);
                        }
                    }
                }
            }

            let notification_manager_state = app.state::<NotificationManagerState<R>>();
            if let Err(e) = notifications::commands::show_recording_stopped_notification(
                &app,
                &notification_manager_state,
            )
            .await
            {
                log_error!("Failed to show recording stopped notification: {}", e);
            } else {
                log_info!("Successfully showed recording stopped notification");
            }

            Ok(())
        }
        Err(e) => {
            log_error!("Failed to stop audio recording: {}", e);
            RECORDING_FLAG.store(false, Ordering::SeqCst);
            tray::update_tray_menu(&app);
            Err(format!("Failed to stop recording: {}", e))
        }
    }
}

#[tauri::command]
async fn is_recording() -> bool {
    audio::recording_commands::is_recording().await
}

#[tauri::command]
fn get_transcription_status() -> TranscriptionStatus {
    TranscriptionStatus {
        chunks_in_queue: 0,
        is_processing: false,
        last_activity_ms: 0,
    }
}

#[tauri::command]
fn read_audio_file(file_path: String) -> Result<Vec<u8>, String> {
    match std::fs::read(&file_path) {
        Ok(data) => Ok(data),
        Err(e) => Err(format!("Failed to read audio file: {}", e)),
    }
}

#[tauri::command]
async fn save_transcript(file_path: String, content: String) -> Result<(), String> {
    log_info!("Saving transcript to: {}", file_path);

    if let Some(parent) = std::path::Path::new(&file_path).parent() {
        if !parent.exists() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create directory: {}", e))?;
        }
    }

    std::fs::write(&file_path, content)
        .map_err(|e| format!("Failed to write transcript: {}", e))?;

    log_info!("Transcript saved successfully");
    Ok(())
}

// Audio level monitoring commands
#[tauri::command]
async fn start_audio_level_monitoring<R: Runtime>(
    app: AppHandle<R>,
    device_names: Vec<String>,
) -> Result<(), String> {
    log_info!(
        "Starting audio level monitoring for devices: {:?}",
        device_names
    );

    audio::simple_level_monitor::start_monitoring(app, device_names)
        .await
        .map_err(|e| format!("Failed to start audio level monitoring: {}", e))
}

#[tauri::command]
async fn stop_audio_level_monitoring() -> Result<(), String> {
    log_info!("Stopping audio level monitoring");

    audio::simple_level_monitor::stop_monitoring()
        .await
        .map_err(|e| format!("Failed to stop audio level monitoring: {}", e))
}

#[tauri::command]
async fn is_audio_level_monitoring() -> bool {
    audio::simple_level_monitor::is_monitoring()
}

#[tauri::command]
async fn get_audio_devices() -> Result<Vec<AudioDevice>, String> {
    list_audio_devices()
        .await
        .map_err(|e| format!("Failed to list audio devices: {}", e))
}

#[tauri::command]
async fn trigger_microphone_permission() -> Result<bool, String> {
    trigger_audio_permission()
        .map_err(|e| format!("Failed to trigger microphone permission: {}", e))
}

#[derive(Serialize)]
struct DefaultDevicesInfo {
    microphone: Option<String>,
    speaker: Option<String>,
}

#[tauri::command]
fn get_default_audio_devices() -> DefaultDevicesInfo {
    use audio::devices::{default_input_device, default_output_device};
    DefaultDevicesInfo {
        microphone: default_input_device().ok().map(|d| d.name),
        speaker: default_output_device().ok().map(|d| d.name),
    }
}

#[tauri::command]
fn open_system_sound_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("x-apple.systempreferences:com.apple.preference.sound")
            .spawn()
            .map_err(|e| format!("Failed: {}", e))?;
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/c", "start", "ms-settings:sound"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("sh")
            .arg("-c")
            .arg("gnome-control-center sound 2>/dev/null || pavucontrol 2>/dev/null || true")
            .spawn()
            .map_err(|e| format!("Failed: {}", e))?;
    }

    Ok(())
}

#[tauri::command]
async fn start_recording_with_devices<R: Runtime>(
    app: AppHandle<R>,
    mic_device_name: Option<String>,
    system_device_name: Option<String>,
) -> Result<(), String> {
    start_recording_with_devices_and_meeting(app, mic_device_name, system_device_name, None).await
}

#[tauri::command]
async fn start_recording_with_devices_and_meeting<R: Runtime>(
    app: AppHandle<R>,
    mic_device_name: Option<String>,
    system_device_name: Option<String>,
    meeting_name: Option<String>,
) -> Result<(), String> {
    log_info!("🚀 CALLED start_recording_with_devices_and_meeting - Mic: {:?}, System: {:?}, Meeting: {:?}",
             mic_device_name, system_device_name, meeting_name);

    let meeting_name_for_notification = meeting_name.clone();

    let recording_result = match (mic_device_name.clone(), system_device_name.clone()) {
        (None, None) => {
            log_info!(
                "No devices specified, starting with defaults and meeting: {:?}",
                meeting_name
            );
            audio::recording_commands::start_recording_with_meeting_name(app.clone(), meeting_name)
                .await
        }
        _ => {
            log_info!(
                "Starting with specified devices: mic={:?}, system={:?}, meeting={:?}",
                mic_device_name,
                system_device_name,
                meeting_name
            );
            audio::recording_commands::start_recording_with_devices_and_meeting(
                app.clone(),
                mic_device_name,
                system_device_name,
                meeting_name,
            )
            .await
        }
    };

    match recording_result {
        Ok(_) => {
            log_info!("Recording started successfully via tauri command");

            let notification_manager_state = app.state::<NotificationManagerState<R>>();
            if let Err(e) = notifications::commands::show_recording_started_notification(
                &app,
                &notification_manager_state,
                meeting_name_for_notification.clone(),
            )
            .await
            {
                log_error!("Failed to show recording started notification: {}", e);
            }

            Ok(())
        }
        Err(e) => {
            log_error!("Failed to start recording via tauri command: {}", e);
            Err(e)
        }
    }
}

#[tauri::command]
async fn focus_main_window<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        if let Err(e) = window.show() {
            return Err(format!("Failed to show main window: {}", e));
        }
        if let Err(e) = window.set_focus() {
            return Err(format!("Failed to focus main window: {}", e));
        }
        Ok(())
    } else {
        Err("Main window not found".to_string())
    }
}

#[tauri::command]
async fn start_window_drag<R: Runtime>(window: tauri::WebviewWindow<R>) -> Result<(), String> {
    window.start_dragging().map_err(|e| format!("{}", e))
}

#[tauri::command]
async fn set_language_preference(language: String) -> Result<(), String> {
    let mut lang_pref = LANGUAGE_PREFERENCE
        .lock()
        .map_err(|e| format!("Failed to set language preference: {}", e))?;
    log_info!("Setting language preference to: {}", language);
    *lang_pref = language;
    Ok(())
}

/// 一键清除所有模型后台，释放内存：
/// - ASR（sherpa-onnx：SenseVoice / X-ASR）
/// - 翻译（OPUS-MT 引擎）
/// - Hy-MT2 翻译 + 会议总结（llama-helper sidecar，直接 kill 释放 GGUF 模型）
#[tauri::command]
fn clear_all_model_backends() -> Result<(), String> {
    sherpa_onnx_engine::commands::unload_all_engines();
    translation::unload_opus_engines();
    tts::unload_tts_engines();
    llama_sidecar::kill_helper();
    log_info!("All model backends cleared");
    Ok(())
}

/// 收集客户端诊断日志（脱敏后的日志尾部），供「意见反馈」勾选后一起上传。
///
/// `max_files` / `since_hours`（2026-09-28）：用户可选附加范围——最近 1/2/5 次运行
/// （按文件数）或最近一天（按 24 小时时间窗）；都不传 = 默认最近 2 个文件（旧行为）。
#[tauri::command]
async fn collect_diag_log(max_files: Option<usize>, since_hours: Option<u32>) -> Result<String, String> {
    // 读文件是阻塞操作 → 丢到阻塞线程池，避免卡住 UI；收集失败也返回说明文本而不是报错，
    // 免得「拿不到日志」把用户的反馈提交整个挡掉。
    tauri::async_runtime::spawn_blocking(move || diagnostics::collect_diag_log(max_files, since_hours))
        .await
        .map_err(|e| format!("收集日志失败: {}", e))
}

/// 应用日志目录的绝对路径：反馈表单「附加日志文件…」对话框的 defaultPath 用。
/// 与诊断收集同一套定位逻辑（diagnostics::log_dir），macOS / Windows 通用。
#[tauri::command]
async fn get_log_dir() -> Option<String> {
    diagnostics::log_dir().map(|p| p.to_string_lossy().into_owned())
}

/// 读取用户在反馈表单里手动挑选的日志文件（脱敏 + 单文件上限），与自动收集的日志一并上传。
#[tauri::command]
async fn collect_manual_logs(paths: Vec<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pbs: Vec<std::path::PathBuf> = paths.into_iter().map(std::path::PathBuf::from).collect();
        diagnostics::collect_manual_logs(&pbs)
    })
    .await
    .map_err(|e| format!("收集日志失败: {}", e))
}

// Internal helper function to get language preference (for use within Rust code)
pub fn get_language_preference_internal() -> Option<String> {
    LANGUAGE_PREFERENCE.lock().ok().map(|lang| lang.clone())
}

/// 启动期致命错误提示。
///
/// Windows release 构建是 GUI 子系统（`windows_subsystem = "windows"`），**没有控制台**：
/// 任何 `eprintln!`/panic 信息都无处输出，用户看到的只是「双击后窗口闪一下就不见了」。
/// 所以这里弹一个原生 MessageBox，让问题至少对用户可见、可截图反馈；
/// 其它平台只记日志（终端里本来就看得见）。
fn show_startup_error(message: &str) {
    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;

        #[link(name = "user32")]
        extern "system" {
            fn MessageBoxW(
                hwnd: *mut std::ffi::c_void,
                lp_text: *const u16,
                lp_caption: *const u16,
                u_type: u32,
            ) -> i32;
        }
        const MB_OK: u32 = 0x0000_0000;
        const MB_ICONERROR: u32 = 0x0000_0010;

        let to_wide = |s: &str| -> Vec<u16> {
            OsStr::new(s)
                .encode_wide()
                .chain(std::iter::once(0))
                .collect()
        };
        let text = to_wide(message);
        let caption = to_wide("VoxMinutes 启动失败");
        // SAFETY: 两个宽字符串都以 NUL 结尾且在整个调用期间存活；hwnd 传 null 表示无父窗口。
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                text.as_ptr(),
                caption.as_ptr(),
                MB_OK | MB_ICONERROR,
            );
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = message;
    }
}

pub fn run() {
    log::set_max_level(log::LevelFilter::Info);

    tauri::Builder::default()
        // ⚠️ 单实例锁必须是**第一个**注册的插件（官方要求）。
        //
        // 为什么必须有（2026-09-30 真机日志实证）：用户双击了两次 → 两个进程同时活着
        // 12 分 32 秒、两个悬浮球、两个托盘图标、**两个进程打开同一个 SQLite 库**；
        // 而且 B 实例在录音中途退出，那段真实录音（Rec_2026-09-30_15-56）没有 stop、
        // 没有合并、没有写库，直接丢失。
        // 有了它之后，第二次启动只会在已有实例里把主窗口唤到前台。
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            log::info!("检测到第二个实例启动 —— 激活已有窗口并退出新进程");
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            } else {
                // 主窗口已被关闭（本项目关闭主窗口即退出，一般到不了这里）
                log::warn!("单实例回调：找不到主窗口");
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .manage(Arc::new(RwLock::new(
            None::<notifications::manager::NotificationManager<tauri::Wry>>,
        )) as NotificationManagerState<tauri::Wry>)
        .manage(audio::init_system_audio_state())
        .setup(|_app| {
            log::info!("Application setup complete");

            // 注册全局 AppHandle，供各模型加载路径发送 model-loading 事件
            llama_sidecar::set_app_handle(_app.handle());

            // Initialize system tray
            if let Err(e) = tray::create_tray(_app.handle()) {
                log::error!("Failed to create system tray: {}", e);
            }

            // 关闭主窗口 = 彻底退出。
            //
            // 2026-09-30 真机反馈：点右上角 X 后主窗口没了，但托盘图标和悬浮球还在、
            // 进程still活着，而且**主窗口再也打不开**（tray.rs 只有
            // `get_webview_window("main")`，窗口已销毁 → 日志里出现
            // "Could not find main window"），用户只能去任务管理器杀进程。
            // 这里显式接住主窗口的关闭请求并退出整个应用（RunEvent::Exit 里的
            // 数据库 checkpoint 等清理逻辑照常执行）。
            if let Some(main_window) = _app.get_webview_window("main") {
                let app_handle = _app.handle().clone();
                main_window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { .. } = event {
                        log::info!("Main window close requested — exiting application");
                        app_handle.exit(0);
                    }
                });
            }

            // Explicitly set the main window icon so Windows taskbar shows the app icon.
            if let Some(main_window) = _app.get_webview_window("main") {
                match tauri::image::Image::from_bytes(include_bytes!("../icons/app_icon.ico")) {
                    Ok(icon) => {
                        if let Err(e) = main_window.set_icon(icon) {
                            log::error!("Failed to set main window icon: {}", e);
                        }
                    }
                    Err(e) => log::error!("Failed to load app_icon.ico for window: {}", e),
                }
            }

            // ── 字幕数据源改为 Rust 侧直连（2026-09-24）──────────────────────────
            //
            // 以前：字幕缓冲由**前端**（useTranscripts 里的 push_subtitle_segment/Translation）
            // 喂 → 主窗口 webview 的 JS 一旦不跑（切页面卸载订阅、窗口最小化被节流、
            // webview 崩了），字幕就停更，哪怕录音与识别都还在正常跑。
            // 现在：Rust 自己监听转写/翻译事件写缓冲（悬浮窗本来就轮询 get_subtitle_segments），
            // 前端页面在不在、切到哪一页、窗口是不是最小化，都不影响字幕刷新。
            {
                use tauri::Listener;
                let app_handle = _app.handle().clone();
                app_handle.listen("transcript-update", move |event: tauri::Event| {
                    #[derive(serde::Deserialize)]
                    struct Seg {
                        sequence_id: u64,
                        text: String,
                        #[serde(default)]
                        is_partial: bool,
                    }
                    if let Ok(u) = serde_json::from_str::<Seg>(event.payload()) {
                        subtitle_overlay::upsert_subtitle_segment(
                            subtitle_overlay::SubtitleSegmentInput {
                                sequence_id: u.sequence_id,
                                text: u.text,
                                is_partial: u.is_partial,
                            },
                        );
                    }
                });

                let app_handle2 = _app.handle().clone();
                app_handle2.listen("translate-update", move |event: tauri::Event| {
                    #[derive(serde::Deserialize)]
                    struct Tr {
                        sequence_id: u64,
                        #[serde(default)]
                        translated_text: String,
                        #[serde(default)]
                        is_partial: bool,
                    }
                    if let Ok(u) = serde_json::from_str::<Tr>(event.payload()) {
                        // 只把**定稿**译文送字幕（与前端原逻辑一致：草稿译文不覆盖悬浮窗）
                        if !u.is_partial && !u.translated_text.is_empty() {
                            subtitle_overlay::upsert_subtitle_translation(
                                subtitle_overlay::SubtitleTranslationInput {
                                    sequence_id: u.sequence_id,
                                    translated_text: u.translated_text,
                                },
                            );
                        }
                    }
                });
                log::info!("Subtitle feed wired to Rust-side listeners (page/webview independent)");
            }

            // Initialize notification system with proper defaults
            log::info!("Initializing notification system...");
            let app_for_notif = _app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let notif_state = app_for_notif.state::<NotificationManagerState<tauri::Wry>>();
                match notifications::commands::initialize_notification_manager(
                    app_for_notif.clone(),
                )
                .await
                {
                    Ok(manager) => {
                        if let Err(e) = manager.set_consent(true).await {
                            log::error!("Failed to set initial consent: {}", e);
                        }
                        if let Err(e) = manager.request_permission().await {
                            log::error!("Failed to request initial permission: {}", e);
                        }

                        let mut state_lock = notif_state.write().await;
                        *state_lock = Some(manager);
                        log::info!("Notification system initialized with default permissions");
                    }
                    Err(e) => {
                        log::error!("Failed to initialize notification manager: {}", e);
                    }
                }
            });

            // Set Sherpa-ONNX models directory
            sherpa_onnx_engine::commands::set_models_directory(&_app.handle());

            // Initialize database (handles first launch detection and conditional setup)
            let init_result = tauri::async_runtime::block_on(async {
                database::setup::initialize_database_on_startup(&_app.handle()).await
            });
            if let Err(e) = init_result {
                // 不要用 .expect()：panic 在 Windows GUI 子系统下没有 stderr，
                // 用户只会看到「双击后窗口闪一下就没了」，日志也停在上一句（2026-09-30 实测）。
                // 改成「明确记日志 + 弹原生错误框 + 干净退出」。
                let msg = format!("数据库初始化失败，应用无法启动。\n\n{e}");
                log::error!("{}", msg);
                show_startup_error(&msg);
                std::process::exit(1);
            }

            // 在首次读取模型选择与启动后台任务前，先执行幂等的本地化升级迁移
            {
                let app_state = _app.state::<state::AppState>();
                let pool = app_state.db_manager.pool();
                tauri::async_runtime::block_on(async {
                    migration::run_startup_migration(_app.handle(), pool).await;
                });
            }

            // 读回持久化的翻译设置（引擎/home 语言/目标语言）写入内存态，读不到保持默认值
            {
                use crate::database::repositories::setting::SettingsRepository;
                let app_state = _app.state::<state::AppState>();
                let pool = app_state.db_manager.pool();
                let (saved_engine, saved_lang, saved_home, saved_flow_pause) =
                    tauri::async_runtime::block_on(async {
                        let engine = SettingsRepository::get(pool, "translation.engine")
                            .await
                            .ok()
                            .flatten();
                        let lang = SettingsRepository::get(pool, "translation.target_lang")
                            .await
                            .ok()
                            .flatten();
                        let home = SettingsRepository::get(pool, "translation.home_lang")
                            .await
                            .ok()
                            .flatten();
                        let flow_pause =
                            SettingsRepository::get(pool, "transcript.flow_pause_secs")
                                .await
                                .ok()
                                .flatten();
                        (engine, lang, home, flow_pause)
                    });
                if let Some(engine) = saved_engine
                    .filter(|e| matches!(e.as_str(), "opus" | "hymt2"))
                {
                    if let Ok(mut guard) = translation::TRANSLATION_ENGINE.lock() {
                        *guard = engine;
                    }
                }
                // home 语言：非法值忽略，保持默认 "zh"
                if let Some(home) =
                    saved_home.filter(|h| matches!(h.as_str(), "en" | "zh" | "ko" | "ja"))
                {
                    if let Ok(mut guard) = translation::HOME_LANG.lock() {
                        *guard = home;
                    }
                }
                // 目标语言：合法的 13 种之一直接读回；存量 "auto" 或非法值
                // 迁移为 home 的默认目标（home != "en" → "en"，home == "en" → "zh"）
                if let Some(lang) = saved_lang {
                    let migrated =
                        if translation::llm::SUPPORTED_TARGET_LANGS.contains(&lang.as_str()) {
                            lang
                        } else {
                            translation::default_target_for_home(&translation::home_lang())
                        };
                    if let Ok(mut guard) = translation::TARGET_LANG.lock() {
                        *guard = migrated;
                    }
                }
                // 流式停顿分段阈值（秒）：读不到/非法值保持默认 10
                if let Some(v) = saved_flow_pause.and_then(|s| s.parse::<u64>().ok()) {
                    if matches!(v, 5 | 10 | 20) {
                        audio::transcription::flow::set_flow_pause_break_secs(v);
                    }
                }
            }

            // 本地模型全部按需加载：不在启动时预加载翻译引擎（OPUS-MT / Hy-MT2），
            // 避免 sidecar 常驻约 1.5GB 内存。首次使用（翻译/总结/录音）时才加载，
            // 加载/卸载进度通过 model-loading 事件以 toast 提示用户。

            // 恢复字幕悬浮窗的可见状态
            {
                let app_for_subtitle = _app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    subtitle_overlay::restore_subtitle_overlay_on_startup(&app_for_subtitle).await;
                });
            }

            // 启动后延迟自动显示悬浮球（定位主窗口右上角内侧，位置不持久化）
            floating_ball::show_floating_ball_on_startup(_app.handle());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            focus_main_window,
            start_window_drag,
            subtitle_overlay::push_subtitle_segment,
            subtitle_overlay::push_subtitle_translation,
            subtitle_overlay::get_subtitle_segments,
            subtitle_overlay::clear_subtitle_segments,
            subtitle_overlay::show_subtitle_window,
            subtitle_overlay::hide_subtitle_window,
            subtitle_overlay::toggle_subtitle_window,
            subtitle_overlay::get_subtitle_window_state,
            subtitle_overlay::set_subtitle_overlay_height,
            subtitle_overlay::start_subtitle_drag,
            floating_ball::show_floating_ball,
            floating_ball::hide_floating_ball,
            floating_ball::toggle_floating_ball,
            floating_ball::get_floating_ball_state,
            floating_ball::set_floating_ball_compact,
            floating_ball::floating_ball_drag_begin,
            floating_ball::floating_ball_drag_to,
            floating_ball::floating_ball_drag_end,
            floating_ball::floating_ball_diag,
            start_recording,
            stop_recording,
            switch_asr_model,
            is_recording,
            get_transcription_status,
            read_audio_file,
            save_transcript,
            // Sherpa-ONNX native ASR commands
            sherpa_onnx_engine::commands::sherpa_onnx_init,
            sherpa_onnx_engine::commands::sherpa_onnx_get_models,
            sherpa_onnx_engine::commands::sherpa_onnx_load_model,
            sherpa_onnx_engine::commands::sherpa_onnx_is_model_loaded,
            sherpa_onnx_engine::commands::sherpa_onnx_get_current_model,
            sherpa_onnx_engine::commands::sherpa_onnx_get_models_directory,
            sherpa_onnx_engine::commands::set_models_directory_custom,
            model_download::get_downloadable_models,
            model_download::download_model,
            model_download::cancel_model_download,
            model_download::delete_model,
            model_download::import_model_file,
            model_download::import_model_folder,
            model_download::summary_local_models,
            get_audio_devices,
            get_default_audio_devices,
            open_system_sound_settings,
            trigger_microphone_permission,
            start_recording_with_devices,
            start_recording_with_devices_and_meeting,
            start_audio_level_monitoring,
            stop_audio_level_monitoring,
            is_audio_level_monitoring,
            audio::recording_commands::pause_recording,
            audio::recording_commands::resume_recording,
            audio::recording_commands::is_recording_paused,
            audio::recording_commands::get_recording_state,
            audio::recording_commands::get_meeting_folder_path,
            audio::recording_commands::get_transcript_history,
            audio::recording_commands::get_recording_meeting_name,
            audio::recording_commands::poll_audio_device_events,
            audio::recording_commands::get_reconnection_status,
            audio::recording_commands::attempt_device_reconnect,
            audio::recording_commands::get_active_audio_output,
            audio::recording_commands::set_mic_mute,
            audio::recording_commands::get_mic_mute,
            audio::recording_commands::toggle_mic_mute,
            audio::incremental_saver::recover_audio_from_checkpoints,
            audio::incremental_saver::cleanup_checkpoints,
            audio::incremental_saver::has_audio_checkpoints,
            api::api_get_recordings,
            api::api_delete_recording,
            api::api_get_recording,
            api::api_get_recording_metadata,
            api::api_get_recording_segments,
            api::api_save_recording_title,
            api::api_save_transcript,
            api::api_search_transcripts,
            api::api_get_transcript_config,
            api::api_save_transcript_config,
            api::api_export_recording,
            api::summary_export_markdown,
            print_window::open_summary_print_window,
            print_window::get_pending_summary_print,
            print_window::print_window,
            api::api_update_segment_text,
            api::api_get_speaker_names,
            api::api_get_retranscribed_model,
            api::api_get_offline_recognition_info,
            api::api_set_speaker_name,
            api::api_get_settings,
            api::api_save_setting,
            api::open_recording_folder,
            api::open_external_url,
            audio::recording_preferences::get_recording_preferences,
            audio::recording_preferences::set_recording_preferences,
            audio::recording_preferences::get_default_recordings_folder_path,
            audio::recording_preferences::open_recordings_folder,
            audio::recording_preferences::select_recording_folder,
            audio::recording_preferences::get_available_audio_backends,
            audio::recording_preferences::get_current_audio_backend,
            audio::recording_preferences::set_audio_backend,
            audio::recording_preferences::get_audio_backend_info,
            set_language_preference,
            frontend_log,
            translation::commands::translate_text,
            translation::commands::set_translation_enabled,
            translation::commands::get_translation_enabled,
            translation::commands::set_translation_target_lang,
            translation::commands::get_translation_target_lang,
            audio::transcription::flow::set_flow_pause_secs,
            audio::transcription::flow::get_flow_pause_secs,
            translation::commands::set_translation_home_lang,
            translation::commands::get_translation_home_lang,
            translation::commands::set_translation_engine,
            translation::commands::get_translation_engine,
            clear_all_model_backends,
            collect_diag_log,
            get_log_dir,
            collect_manual_logs,
            diagnostics::open_log_folder,
            diagnostics::get_build_info,
            tts::tts_list_models,
            tts::tts_synthesize,
            tts::save_tts_audio,
            notifications::commands::get_notification_settings,
            notifications::commands::set_notification_settings,
            notifications::commands::request_notification_permission,
            notifications::commands::show_notification,
            notifications::commands::show_test_notification,
            notifications::commands::is_dnd_active,
            notifications::commands::get_system_dnd_status,
            notifications::commands::set_manual_dnd,
            notifications::commands::set_notification_consent,
            notifications::commands::clear_notifications,
            notifications::commands::is_notification_system_ready,
            notifications::commands::initialize_notification_manager_manual,
            notifications::commands::test_notification_with_auto_consent,
            notifications::commands::get_notification_stats,
            audio::system_audio_commands::start_system_audio_capture_command,
            audio::system_audio_commands::list_system_audio_devices_command,
            audio::system_audio_commands::check_system_audio_permissions_command,
            audio::system_audio_commands::start_system_audio_monitoring,
            audio::system_audio_commands::stop_system_audio_monitoring,
            audio::system_audio_commands::get_system_audio_monitoring_status,
            audio::permissions::check_screen_recording_permission_command,
            audio::permissions::request_screen_recording_permission_command,
            audio::permissions::trigger_system_audio_permission_command,
            database::commands::check_first_launch,
            database::commands::initialize_fresh_database,
            database::commands::get_database_directory,
            database::commands::open_database_folder,
            #[cfg(target_os = "macos")]
            utils::open_system_settings,
            audio::merge::api_merge_recordings,
            audio::retranscription::start_retranscription_command,
            audio::retranscription::cancel_retranscription_command,
            audio::retranscription::is_retranscription_in_progress_command,
            audio::import::select_and_validate_audio_command,
            audio::import::validate_audio_file_command,
            audio::import::start_import_audio_command,
            audio::import::cancel_import_command,
            audio::import::is_import_in_progress_command,
            audio::quick_transcribe::quick_transcribe,
            audio::quick_transcribe::benchmark_asr,
            audio::quick_transcribe::prepare_auto_test_audio,
            audio::audio_test::start_audio_test,
            audio::audio_test::stop_audio_test,
            audio::audio_test::replay_audio_test,
            get_audio_processing_flags,
            set_audio_processing_flags,
            summary::local::summary_cancel,
            summary::local::summary_local_generate,
            summary::storage::summary_save,
            summary::storage::summary_load,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                log::info!("Application exiting, cleaning up resources...");
                llama_sidecar::shutdown_helper();
                tauri::async_runtime::block_on(async {
                    // Clean up database connection and checkpoint WAL
                    if let Some(app_state) = _app_handle.try_state::<state::AppState>() {
                        log::info!("Starting database cleanup...");
                        if let Err(e) = app_state.db_manager.cleanup().await {
                            log::error!("Failed to cleanup database: {}", e);
                        } else {
                            log::info!("Database cleanup completed successfully");
                        }
                    } else {
                        log::warn!(
                            "AppState not available for database cleanup (likely first launch)"
                        );
                    }
                });
                log::info!("Application cleanup complete");
            }
        });
}
