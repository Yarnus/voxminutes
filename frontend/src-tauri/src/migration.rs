//! Idempotent upgrade migration from legacy cloud/remote configurations to local-only mode.
//!
//! Runs on startup before reading model selections or starting background tasks.
//! Never performs network requests and never logs secret values (API keys, license tokens, endpoints).

use serde::Deserialize;
use sqlx::SqlitePool;
use std::path::Path;
use tauri::{AppHandle, Runtime};
use tauri_plugin_store::StoreExt;

use crate::database::repositories::setting::SettingsRepository;
use crate::model_download::{is_model_installed_in, HY_MT2_MODEL_ID, SUMMARY_MODEL_IDS};
use crate::sherpa_onnx_engine::commands::{
    find_sense_voice_dir_in, find_x_asr_model_dir_in, resolved_models_dir,
};

const REMOTE_CONFIG_FILE: &str = "remote_asr_config.json";
const REMOTE_LICENSE_FILE: &str = "remote_license";
const KEYRING_SERVICE: &str = "voxminutes";
const KEYRING_USER: &str = "remote-license";

const SETTINGS_STORE_FILE: &str = "settings.json";
const RECORDING_PREFS_STORE_FILE: &str = "recording_preferences.json";

/// SQLite `settings` keys removed unconditionally during local-only migration.
const SQLITE_KEYS_TO_DELETE: &[&str] = &[
    "transcript.api_key",
    "model.api_key",
    "model.ollama_endpoint",
    "summary.api_config",
];

/// Tauri `settings.json` store keys removed unconditionally during local-only migration.
const SETTINGS_STORE_KEYS_TO_DELETE: &[&str] = &["remote.enabled", "remote.enabled.defaulted_v2"];

/// Legacy `remote_asr_config.json` schema kept for upgrade deserialization & verification.
#[derive(Debug, Clone, Deserialize, Default, PartialEq, Eq)]
pub struct LegacyRemoteAsrConfig {
    #[serde(default)]
    pub endpoint: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub asr_mode: String,
    #[serde(default)]
    pub asr_offline_model: String,
    #[serde(default)]
    pub translate_model: String,
    #[serde(default)]
    pub summary_model: String,
    #[serde(default)]
    pub tts_model: String,
}

/// Legacy `summary.api_config` schema kept for upgrade deserialization & verification.
#[derive(Debug, Clone, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LegacySummaryApiConfig {
    #[serde(default)]
    pub protocol: String,
    #[serde(default)]
    pub endpoint: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub model: String,
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct MigrationReport {
    pub removed_files: usize,
    pub removed_settings_store_keys: usize,
    pub removed_sqlite_keys: usize,
    pub migrated_asr: bool,
    pub migrated_summary_model: bool,
    pub migrated_translation_engine: bool,
    pub migrated_recording_prefs: bool,
}

fn is_remote_asr_value(provider: Option<&str>, model: Option<&str>) -> bool {
    let p = provider.unwrap_or_default();
    let m = model.unwrap_or_default();
    p == "remote-qwen3-asr"
        || p == "remote"
        || m == "remote"
        || m.starts_with("qwen3-asr-remote")
}

fn is_valid_local_asr(provider: Option<&str>, model: Option<&str>) -> bool {
    match (provider, model) {
        (Some(p), Some(m)) if (p == "x-asr" || p == "sherpaonnx") && m.starts_with("x-asr-") => {
            true
        }
        (Some("sherpaonnx"), Some("sense-voice")) => true,
        _ => false,
    }
}

/// Pick the best installed local ASR `(provider, model)` under `models_dir`.
fn pick_installed_local_asr(models_dir: &Path) -> Option<(&'static str, &'static str)> {
    if find_x_asr_model_dir_in(models_dir).is_some() {
        Some(("x-asr", "x-asr-480ms"))
    } else if find_sense_voice_dir_in(models_dir).is_some() {
        Some(("sherpaonnx", "sense-voice"))
    } else {
        None
    }
}

/// Pick the best installed local translation engine under `models_dir`.
fn pick_installed_local_translation(models_dir: &Path) -> Option<&'static str> {
    if is_model_installed_in(models_dir, HY_MT2_MODEL_ID) {
        Some("hymt2")
    } else if is_model_installed_in(models_dir, "opus-mt-zh-en")
        && is_model_installed_in(models_dir, "opus-mt-en-zh")
    {
        Some("opus")
    } else {
        None
    }
}

/// Pick the first installed local summary model under `models_dir`.
fn pick_installed_local_summary(models_dir: &Path) -> Option<&'static str> {
    SUMMARY_MODEL_IDS
        .iter()
        .copied()
        .find(|id| is_model_installed_in(models_dir, id))
}

fn remove_file_if_exists(path: &Path) -> bool {
    match std::fs::remove_file(path) {
        Ok(()) => true,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(e) => {
            log::warn!("Migration: failed to remove {}: {}", path.display(), e);
            false
        }
    }
}

fn is_notice_cache_file(name: &str) -> bool {
    name == "notice_documents.json"
        || (name.starts_with("notice_documents.") && name.ends_with(".json"))
}

/// Clean legacy remote config, plaintext license fallback, and cached notices in `<config_dir>/voxminutes`.
/// Never reads/logs secret contents and never touches `models_dir.json`.
fn migrate_config_dir(vox_config_dir: &Path) -> usize {
    let mut removed = 0usize;

    let remote_cfg = vox_config_dir.join(REMOTE_CONFIG_FILE);
    if remote_cfg.exists() {
        // Parse purely to validate/acknowledge legacy format; never log endpoint or fields.
        if let Ok(raw) = std::fs::read_to_string(&remote_cfg) {
            let _ = serde_json::from_str::<LegacyRemoteAsrConfig>(&raw);
        }
        if remove_file_if_exists(&remote_cfg) {
            removed += 1;
        }
    }

    if remove_file_if_exists(&vox_config_dir.join(REMOTE_LICENSE_FILE)) {
        removed += 1;
    }

    if let Ok(entries) = std::fs::read_dir(vox_config_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            if let Some(name) = entry.file_name().to_str() {
                if is_notice_cache_file(name) && remove_file_if_exists(&path) {
                    removed += 1;
                }
            }
        }
    }

    removed
}

/// Delete legacy `remote-license` from OS keychain without reading or logging its value.
fn clear_legacy_keyring_credential() {
    match keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER) {
        Ok(entry) => match entry.delete_credential() {
            Ok(()) => log::info!("Migration: cleared legacy remote credential from keychain"),
            Err(keyring::Error::NoEntry) => {}
            Err(e) => log::warn!("Migration: could not clear legacy keychain credential: {}", e),
        },
        Err(e) => log::warn!("Migration: keychain unavailable during cleanup: {}", e),
    }
}

/// Migrate a `recording_preferences` JSON object in-place if `defaultAsrModel` points to a remote model.
pub(crate) fn migrate_recording_prefs_json(
    prefs: &mut serde_json::Value,
    models_dir: &Path,
) -> bool {
    let Some(obj) = prefs.as_object_mut() else {
        return false;
    };
    let current = obj
        .get("defaultAsrModel")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if !is_remote_asr_value(None, Some(current)) {
        return false;
    }
    let replacement = match pick_installed_local_asr(models_dir) {
        Some((_, model)) => serde_json::Value::String(model.to_string()),
        None => serde_json::Value::Null,
    };
    obj.insert("defaultAsrModel".to_string(), replacement);
    true
}

/// Run the idempotent SQLite + config-directory migration. Separated from Tauri `AppHandle`
/// so tests can exercise real SQLite databases, files, and store JSON directly.
pub(crate) async fn migrate_core(
    pool: &SqlitePool,
    vox_config_dir: Option<&Path>,
    models_dir: &Path,
    recording_prefs_value: Option<&mut serde_json::Value>,
) -> Result<MigrationReport, String> {
    let mut report = MigrationReport::default();

    if let Some(dir) = vox_config_dir {
        report.removed_files = migrate_config_dir(dir);
    }

    // 1. Delete legacy secret / remote API keys from SQLite `settings`.
    for key in SQLITE_KEYS_TO_DELETE {
        if SettingsRepository::get(pool, key)
            .await
            .map_err(|e| e.to_string())?
            .is_some()
        {
            SettingsRepository::delete(pool, key)
                .await
                .map_err(|e| e.to_string())?;
            report.removed_sqlite_keys += 1;
        }
    }

    // 2. Migrate ASR provider/model selection if remote or unsupported.
    let provider = SettingsRepository::get(pool, "transcript.provider")
        .await
        .map_err(|e| e.to_string())?;
    let model = SettingsRepository::get(pool, "transcript.model")
        .await
        .map_err(|e| e.to_string())?;

    let has_asr_setting = provider.is_some() || model.is_some();
    if has_asr_setting
        && !is_valid_local_asr(provider.as_deref(), model.as_deref())
        && (is_remote_asr_value(provider.as_deref(), model.as_deref())
            || provider
                .as_deref()
                .map(|p| p != "sherpaonnx" && p != "x-asr")
                .unwrap_or(false))
    {
        match pick_installed_local_asr(models_dir) {
            Some((local_provider, local_model)) => {
                SettingsRepository::set(pool, "transcript.provider", local_provider)
                    .await
                    .map_err(|e| e.to_string())?;
                SettingsRepository::set(pool, "transcript.model", local_model)
                    .await
                    .map_err(|e| e.to_string())?;
            }
            None => {
                // Pending import/download state: empty model avoids falling back to missing defaults.
                SettingsRepository::set(pool, "transcript.provider", "sherpaonnx")
                    .await
                    .map_err(|e| e.to_string())?;
                SettingsRepository::set(pool, "transcript.model", "")
                    .await
                    .map_err(|e| e.to_string())?;
            }
        }
        report.migrated_asr = true;
    }

    // 3. Migrate summary model selection (`model.provider` / `model.name`).
    let model_provider = SettingsRepository::get(pool, "model.provider")
        .await
        .map_err(|e| e.to_string())?;
    if let Some(mp) = model_provider.as_deref() {
        if mp != "builtin-ai" && mp != "local" {
            match pick_installed_local_summary(models_dir) {
                Some(local_summary) => {
                    SettingsRepository::set(pool, "model.provider", "builtin-ai")
                        .await
                        .map_err(|e| e.to_string())?;
                    SettingsRepository::set(pool, "model.name", local_summary)
                        .await
                        .map_err(|e| e.to_string())?;
                }
                None => {
                    SettingsRepository::delete(pool, "model.provider")
                        .await
                        .map_err(|e| e.to_string())?;
                    SettingsRepository::delete(pool, "model.name")
                        .await
                        .map_err(|e| e.to_string())?;
                    SettingsRepository::delete(pool, "model.whisper_model")
                        .await
                        .map_err(|e| e.to_string())?;
                }
            }
            report.migrated_summary_model = true;
        }
    }

    // 4. Migrate translation engine (`translation.engine`).
    let tr_engine = SettingsRepository::get(pool, "translation.engine")
        .await
        .map_err(|e| e.to_string())?;
    if let Some(engine) = tr_engine.as_deref() {
        if engine != "opus" && engine != "hymt2" {
            match pick_installed_local_translation(models_dir) {
                Some(local_engine) => {
                    SettingsRepository::set(pool, "translation.engine", local_engine)
                        .await
                        .map_err(|e| e.to_string())?;
                }
                None => {
                    SettingsRepository::delete(pool, "translation.engine")
                        .await
                        .map_err(|e| e.to_string())?;
                }
            }
            report.migrated_translation_engine = true;
        }
    }

    // 5. Migrate `recording_preferences.json` defaultAsrModel if remote.
    if let Some(prefs) = recording_prefs_value {
        if migrate_recording_prefs_json(prefs, models_dir) {
            report.migrated_recording_prefs = true;
        }
    }

    Ok(report)
}

/// Execute idempotent local-only upgrade migration on application startup.
/// Must run after database & models directory initialization and before reading
/// model selections or launching background tasks.
pub async fn run_startup_migration<R: Runtime>(app: &AppHandle<R>, pool: &SqlitePool) {
    let vox_config_dir = dirs::config_dir().map(|mut p| {
        p.push("voxminutes");
        p
    });
    let models_dir = resolved_models_dir();

    // Clean legacy remote flags from Tauri `settings.json`.
    let mut removed_store_keys = 0usize;
    if let Ok(store) = app.store(SETTINGS_STORE_FILE) {
        for key in SETTINGS_STORE_KEYS_TO_DELETE {
            if store.get(key).is_some() {
                store.delete(key);
                removed_store_keys += 1;
            }
        }
        if removed_store_keys > 0 {
            if let Err(e) = store.save() {
                log::warn!("Migration: failed to save {}: {}", SETTINGS_STORE_FILE, e);
            }
        }
    }

    // Read optional `recording_preferences.json` preferences value so `migrate_core` can update it.
    let prefs_store = app.store(RECORDING_PREFS_STORE_FILE).ok();
    let mut prefs_val = prefs_store
        .as_ref()
        .and_then(|s| s.get("preferences"))
        .map(|v| v.clone());

    let core_res = migrate_core(
        pool,
        vox_config_dir.as_deref(),
        &models_dir,
        prefs_val.as_mut(),
    )
    .await;

    match core_res {
        Ok(mut report) => {
            report.removed_settings_store_keys = removed_store_keys;
            if report.migrated_recording_prefs {
                if let (Some(store), Some(updated)) = (prefs_store.as_ref(), prefs_val) {
                    store.set("preferences", updated);
                    if let Err(e) = store.save() {
                        log::warn!(
                            "Migration: failed to save {}: {}",
                            RECORDING_PREFS_STORE_FILE,
                            e
                        );
                    }
                }
            }
            if report != MigrationReport::default() {
                log::info!(
                    "Local-only migration applied: files_removed={}, store_keys_removed={}, sqlite_keys_removed={}, asr={}, summary={}, translation={}, rec_prefs={}",
                    report.removed_files,
                    report.removed_settings_store_keys,
                    report.removed_sqlite_keys,
                    report.migrated_asr,
                    report.migrated_summary_model,
                    report.migrated_translation_engine,
                    report.migrated_recording_prefs
                );
            }
        }
        Err(e) => {
            log::warn!("Local-only migration encountered an error: {}", e);
        }
    }

    // Clear keychain credential last; never touches network or logs token values.
    clear_legacy_keyring_credential();
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
    use std::fs;
    use tempfile::TempDir;

    async fn setup_test_pool(db_path: &Path) -> SqlitePool {
        let opts = SqliteConnectOptions::new()
            .filename(db_path)
            .create_if_missing(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(opts)
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    fn create_sense_voice_model(models_dir: &Path) {
        let dir = models_dir.join("sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("model.onnx"), b"stub").unwrap();
        fs::write(dir.join("tokens.txt"), b"stub").unwrap();
    }

    fn create_x_asr_model(models_dir: &Path) {
        let dir = models_dir
            .join("sherpa-onnx-x-asr-480ms-streaming-zipformer-transducer-zh-en-punct-2026-06-05");
        fs::create_dir_all(&dir).unwrap();
        for f in ["encoder.onnx", "decoder.onnx", "joiner.onnx", "tokens.txt"] {
            fs::write(dir.join(f), b"stub").unwrap();
        }
    }

    fn create_hymt2_model(models_dir: &Path) {
        let dir = models_dir.join("hy-mt2-1.8b");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("Hy-MT2-1.8B-Q4_K_M.gguf"), b"GGUF").unwrap();
    }

    fn create_summary_model(models_dir: &Path) {
        let dir = models_dir.join("qwen2.5-3b-instruct");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("qwen2.5-3b-instruct-q4_k_m.gguf"), b"GGUF").unwrap();
    }

    async fn seed_meeting_history(pool: &SqlitePool, folder: &Path) {
        fs::create_dir_all(folder).unwrap();
        let audio_file = folder.join("audio.mp4");
        fs::write(&audio_file, b"fake-audio-data").unwrap();
        let summary_file = folder.join("_summary_realtime.md");
        fs::write(&summary_file, "# Meeting Summary\n- Point 1").unwrap();

        sqlx::query(
            "INSERT INTO recordings (id, title, created_at, updated_at, duration_ms, audio_path, folder_path, source, asr_engine, language, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind("rec-1")
        .bind("Weekly Sync")
        .bind("2026-09-01T10:00:00Z")
        .bind("2026-09-01T10:15:00Z")
        .bind(900_000_i64)
        .bind(audio_file.to_string_lossy().as_ref())
        .bind(folder.to_string_lossy().as_ref())
        .bind("realtime")
        .bind("qwen3-asr-remote-streaming")
        .bind("zh")
        .bind("completed")
        .execute(pool)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO transcript_segments (id, recording_id, text, start_ms, end_ms, speaker, source, created_at, translation)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind("seg-1")
        .bind("rec-1")
        .bind("大家好")
        .bind(0_i64)
        .bind(1500_i64)
        .bind("Alice")
        .bind("realtime")
        .bind("2026-09-01T10:00:01Z")
        .bind("Hello everyone")
        .execute(pool)
        .await
        .unwrap();
    }

    async fn assert_meeting_history_intact(pool: &SqlitePool, folder: &Path) {
        let rec: (String, String, String) =
            sqlx::query_as("SELECT title, audio_path, folder_path FROM recordings WHERE id = 'rec-1'")
                .fetch_one(pool)
                .await
                .unwrap();
        assert_eq!(rec.0, "Weekly Sync");
        assert!(Path::new(&rec.1).exists());
        assert_eq!(Path::new(&rec.2), folder);

        let seg: (String, Option<String>, String) = sqlx::query_as(
            "SELECT text, speaker, translation FROM transcript_segments WHERE id = 'seg-1'",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        assert_eq!(seg.0, "大家好");
        assert_eq!(seg.1.as_deref(), Some("Alice"));
        assert_eq!(seg.2, "Hello everyone");

        let summary = fs::read_to_string(folder.join("_summary_realtime.md")).unwrap();
        assert_eq!(summary, "# Meeting Summary\n- Point 1");
    }

    #[test]
    fn deserializes_legacy_remote_and_summary_configs() {
        let remote_json = r#"{
            "endpoint": "https://example.invalid",
            "model": "doubao-asr-streaming-2.0",
            "asr_mode": "streaming",
            "asr_offline_model": "qwen-asr",
            "translate_model": "qwen-flash",
            "summary_model": "deepseek-chat",
            "tts_model": "mimo-v2.5-tts"
        }"#;
        let parsed: LegacyRemoteAsrConfig = serde_json::from_str(remote_json).unwrap();
        assert_eq!(parsed.model, "doubao-asr-streaming-2.0");
        assert_eq!(parsed.tts_model, "mimo-v2.5-tts");

        let summary_json = r#"{
            "protocol": "openai",
            "endpoint": "https://api.example.invalid/v1",
            "apiKey": "sk-test-dummy-000000",
            "model": "gpt-4o-mini"
        }"#;
        let parsed_summary: LegacySummaryApiConfig = serde_json::from_str(summary_json).unwrap();
        assert_eq!(parsed_summary.protocol, "openai");
        assert_eq!(parsed_summary.model, "gpt-4o-mini");
    }

    #[tokio::test]
    async fn sample1_fresh_install_runs_twice_idempotently() {
        let tmp = TempDir::new().unwrap();
        let pool = setup_test_pool(&tmp.path().join("db.sqlite")).await;
        let cfg_dir = tmp.path().join("config");
        let models_dir = tmp.path().join("models");
        fs::create_dir_all(&cfg_dir).unwrap();
        fs::create_dir_all(&models_dir).unwrap();

        let r1 = migrate_core(&pool, Some(&cfg_dir), &models_dir, None)
            .await
            .unwrap();
        assert_eq!(r1, MigrationReport::default());

        let r2 = migrate_core(&pool, Some(&cfg_dir), &models_dir, None)
            .await
            .unwrap();
        assert_eq!(r2, MigrationReport::default());
        assert!(SettingsRepository::get_all(&pool).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn sample2_local_only_install_preserves_selections_and_history() {
        let tmp = TempDir::new().unwrap();
        let pool = setup_test_pool(&tmp.path().join("db.sqlite")).await;
        let cfg_dir = tmp.path().join("config");
        let models_dir = tmp.path().join("models");
        let meeting_dir = tmp.path().join("recordings/rec-1");
        fs::create_dir_all(&cfg_dir).unwrap();
        fs::create_dir_all(&models_dir).unwrap();
        create_sense_voice_model(&models_dir);
        fs::write(cfg_dir.join("models_dir.json"), r#""/custom/models""#).unwrap();

        seed_meeting_history(&pool, &meeting_dir).await;
        SettingsRepository::set(&pool, "transcript.provider", "sherpaonnx")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "transcript.model", "sense-voice")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "model.provider", "builtin-ai")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "model.name", "qwen2.5-3b-instruct-q4_k_m")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "translation.engine", "opus")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "export.default_dir", "/exports")
            .await
            .unwrap();

        for _ in 0..2 {
            let report = migrate_core(&pool, Some(&cfg_dir), &models_dir, None)
                .await
                .unwrap();
            assert_eq!(report, MigrationReport::default());
        }

        assert_eq!(
            SettingsRepository::get(&pool, "transcript.provider")
                .await
                .unwrap()
                .as_deref(),
            Some("sherpaonnx")
        );
        assert_eq!(
            SettingsRepository::get(&pool, "transcript.model")
                .await
                .unwrap()
                .as_deref(),
            Some("sense-voice")
        );
        assert_eq!(
            SettingsRepository::get(&pool, "model.provider")
                .await
                .unwrap()
                .as_deref(),
            Some("builtin-ai")
        );
        assert_eq!(
            SettingsRepository::get(&pool, "translation.engine")
                .await
                .unwrap()
                .as_deref(),
            Some("opus")
        );
        assert_eq!(
            SettingsRepository::get(&pool, "export.default_dir")
                .await
                .unwrap()
                .as_deref(),
            Some("/exports")
        );
        assert_eq!(
            fs::read_to_string(cfg_dir.join("models_dir.json")).unwrap(),
            r#""/custom/models""#
        );
        assert_meeting_history_intact(&pool, &meeting_dir).await;
    }

    #[tokio::test]
    async fn sample3_legacy_cloud_with_local_models_migrates_and_purges_secrets() {
        let tmp = TempDir::new().unwrap();
        let pool = setup_test_pool(&tmp.path().join("db.sqlite")).await;
        let cfg_dir = tmp.path().join("config");
        let models_dir = tmp.path().join("models");
        let meeting_dir = tmp.path().join("recordings/rec-1");
        fs::create_dir_all(&cfg_dir).unwrap();
        fs::create_dir_all(&models_dir).unwrap();
        create_x_asr_model(&models_dir);
        create_hymt2_model(&models_dir);
        create_summary_model(&models_dir);
        fs::write(cfg_dir.join("models_dir.json"), r#""/custom/models""#).unwrap();

        // Legacy cloud files (dummy fixtures only)
        fs::write(
            cfg_dir.join("remote_asr_config.json"),
            r#"{"endpoint":"https://dummy.invalid","model":"doubao-asr-streaming-2.0","tts_model":"mimo-v2.5-tts"}"#,
        )
        .unwrap();
        fs::write(cfg_dir.join("remote_license"), "vx-dummy-token-0000").unwrap();
        fs::write(cfg_dir.join("notice_documents.json"), r#"{"items":[]}"#).unwrap();
        fs::write(cfg_dir.join("notice_documents.en.json"), r#"{"items":[]}"#).unwrap();

        seed_meeting_history(&pool, &meeting_dir).await;
        SettingsRepository::set(&pool, "transcript.provider", "remote-qwen3-asr")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "transcript.model", "qwen3-asr-remote-streaming")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "transcript.api_key", "sk-dummy-transcript")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "model.provider", "openai")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "model.name", "gpt-4o")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "model.api_key", "sk-dummy-model")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "model.ollama_endpoint", "http://192.168.1.2:11434")
            .await
            .unwrap();
        SettingsRepository::set(
            &pool,
            "summary.api_config",
            r#"{"protocol":"openai","endpoint":"https://dummy.invalid/v1","apiKey":"sk-dummy-sum","model":"gpt-4o"}"#,
        )
        .await
        .unwrap();
        SettingsRepository::set(&pool, "translation.engine", "remote")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "translation.target_lang", "ja")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "export.default_dir", "/exports")
            .await
            .unwrap();

        let mut prefs = serde_json::json!({
            "recordingsFolder": "/recordings",
            "autoSave": true,
            "defaultAsrModel": "qwen3-asr-remote-streaming"
        });

        let r1 = migrate_core(&pool, Some(&cfg_dir), &models_dir, Some(&mut prefs))
            .await
            .unwrap();
        assert_eq!(r1.removed_files, 4);
        assert_eq!(r1.removed_sqlite_keys, 4);
        assert!(r1.migrated_asr);
        assert!(r1.migrated_summary_model);
        assert!(r1.migrated_translation_engine);
        assert!(r1.migrated_recording_prefs);

        // Second run must be a strict no-op (idempotent).
        let r2 = migrate_core(&pool, Some(&cfg_dir), &models_dir, Some(&mut prefs))
            .await
            .unwrap();
        assert_eq!(r2, MigrationReport::default());

        assert!(!cfg_dir.join("remote_asr_config.json").exists());
        assert!(!cfg_dir.join("remote_license").exists());
        assert!(!cfg_dir.join("notice_documents.json").exists());
        assert!(!cfg_dir.join("notice_documents.en.json").exists());
        assert!(cfg_dir.join("models_dir.json").exists());

        for deleted in SQLITE_KEYS_TO_DELETE {
            assert!(SettingsRepository::get(&pool, deleted).await.unwrap().is_none());
        }

        assert_eq!(
            SettingsRepository::get(&pool, "transcript.provider")
                .await
                .unwrap()
                .as_deref(),
            Some("x-asr")
        );
        assert_eq!(
            SettingsRepository::get(&pool, "transcript.model")
                .await
                .unwrap()
                .as_deref(),
            Some("x-asr-480ms")
        );
        assert_eq!(
            SettingsRepository::get(&pool, "model.provider")
                .await
                .unwrap()
                .as_deref(),
            Some("builtin-ai")
        );
        assert_eq!(
            SettingsRepository::get(&pool, "model.name")
                .await
                .unwrap()
                .as_deref(),
            Some("qwen2.5-3b-instruct-q4_k_m")
        );
        assert_eq!(
            SettingsRepository::get(&pool, "translation.engine")
                .await
                .unwrap()
                .as_deref(),
            Some("hymt2")
        );
        assert_eq!(
            SettingsRepository::get(&pool, "translation.target_lang")
                .await
                .unwrap()
                .as_deref(),
            Some("ja")
        );
        assert_eq!(prefs["defaultAsrModel"], "x-asr-480ms");
        assert_eq!(prefs["recordingsFolder"], "/recordings");

        assert_meeting_history_intact(&pool, &meeting_dir).await;
    }

    #[tokio::test]
    async fn sample3_legacy_cloud_without_local_models_enters_pending_state() {
        let tmp = TempDir::new().unwrap();
        let pool = setup_test_pool(&tmp.path().join("db.sqlite")).await;
        let cfg_dir = tmp.path().join("config");
        let models_dir = tmp.path().join("models");
        fs::create_dir_all(&cfg_dir).unwrap();
        fs::create_dir_all(&models_dir).unwrap();

        SettingsRepository::set(&pool, "transcript.provider", "remote-qwen3-asr")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "transcript.model", "remote")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "model.provider", "gateway")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "model.name", "deepseek-chat")
            .await
            .unwrap();
        SettingsRepository::set(&pool, "translation.engine", "custom-api")
            .await
            .unwrap();

        let mut prefs = serde_json::json!({
            "recordingsFolder": "/recordings",
            "autoSave": true,
            "defaultAsrModel": "remote"
        });

        let r1 = migrate_core(&pool, Some(&cfg_dir), &models_dir, Some(&mut prefs))
            .await
            .unwrap();
        assert!(r1.migrated_asr);
        assert!(r1.migrated_summary_model);
        assert!(r1.migrated_translation_engine);
        assert!(r1.migrated_recording_prefs);

        let r2 = migrate_core(&pool, Some(&cfg_dir), &models_dir, Some(&mut prefs))
            .await
            .unwrap();
        assert_eq!(r2, MigrationReport::default());

        assert_eq!(
            SettingsRepository::get(&pool, "transcript.model")
                .await
                .unwrap()
                .as_deref(),
            Some("")
        );
        assert!(SettingsRepository::get(&pool, "model.provider")
            .await
            .unwrap()
            .is_none());
        assert!(SettingsRepository::get(&pool, "translation.engine")
            .await
            .unwrap()
            .is_none());
        assert_eq!(prefs["defaultAsrModel"], serde_json::Value::Null);
    }
}
