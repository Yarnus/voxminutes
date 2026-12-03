//! Local offline Text-to-Speech (TTS) backed by `sherpa-onnx::OfflineTts`.
//!
//! Scans the user's local models directory for installed local TTS models
//! (`vits-piper-zh_CN-chaowen-medium`, `matcha-icefall-zh-baker`, and
//! `supertonic`), synthesizes PCM audio offline on CPU, and encodes the result
//! as base64 WAV for playback/export in the frontend.

use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use serde::Serialize;
use sherpa_onnx::{
    GenerationConfig, OfflineTts, OfflineTtsConfig, OfflineTtsMatchaModelConfig,
    OfflineTtsSupertonicModelConfig, OfflineTtsVitsModelConfig,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use tauri_plugin_dialog::DialogExt;

/// Local TTS audio payload returned to the frontend.
#[derive(Debug, Serialize)]
pub struct TtsSynthesisResult {
    pub audio_base64: String,
    pub content_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalTtsVoice {
    pub id: String,
    pub label: String,
    pub gender: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalTtsModel {
    pub id: String,
    pub display_name: String,
    pub family: String,
    pub languages: Vec<String>,
    pub voices: Vec<LocalTtsVoice>,
    pub installed: bool,
}

pub const PIPER_ZH_MODEL_ID: &str = "vits-piper-zh_CN-chaowen-medium";
pub const MATCHA_ZH_MODEL_ID: &str = "matcha-icefall-zh-baker";
pub const SUPERTONIC_MODEL_ID: &str = "supertonic";

const SUPERTONIC_LANGS: &[&str] = &[
    "en", "ja", "ko", "es", "fr", "de", "pt", "ru", "ar", "hi", "vi", "it", "nl", "pl", "tr", "uk",
    "id", "sv", "da", "fi", "el", "hu", "ro", "cs", "sk", "sl", "bg", "hr", "lt", "lv", "et",
];

struct CachedTts {
    model_id: String,
    model_dir: PathBuf,
    engine: OfflineTts,
}

static TTS_ENGINE_CACHE: LazyLock<Mutex<Option<CachedTts>>> = LazyLock::new(|| Mutex::new(None));

/// Release any cached local TTS model from memory.
pub fn unload_tts_engines() {
    if let Ok(mut guard) = TTS_ENGINE_CACHE.lock() {
        *guard = None;
    }
}

fn find_first_existing(dir: &Path, candidates: &[&str]) -> Option<PathBuf> {
    candidates
        .iter()
        .map(|name| dir.join(name))
        .find(|p| p.is_file())
}

fn resolve_piper_dir(models_dir: &Path) -> Option<PathBuf> {
    let dir = models_dir.join(PIPER_ZH_MODEL_ID);
    if dir.join("zh_CN-chaowen-medium.onnx").is_file() && dir.join("tokens.txt").is_file() {
        Some(dir)
    } else {
        None
    }
}

fn resolve_matcha_dir(models_dir: &Path) -> Option<PathBuf> {
    let dir = models_dir.join(MATCHA_ZH_MODEL_ID);
    if dir.join("model-steps-3.onnx").is_file()
        && dir.join("vocoder.onnx").is_file()
        && dir.join("tokens.txt").is_file()
        && dir.join("lexicon.txt").is_file()
    {
        Some(dir)
    } else {
        None
    }
}

fn resolve_supertonic_dir(models_dir: &Path) -> Option<PathBuf> {
    let candidates = [
        models_dir.join(SUPERTONIC_MODEL_ID),
        models_dir.join("sherpa-onnx-supertonic-3-tts-int8-2026-05-11"),
    ];
    candidates.into_iter().find(|dir| {
        dir.join("tts.json").is_file()
            && dir.join("unicode_indexer.bin").is_file()
            && dir.join("voice.bin").is_file()
            && find_first_existing(dir, &["duration_predictor.int8.onnx", "duration_predictor.onnx"])
                .is_some()
            && find_first_existing(dir, &["text_encoder.int8.onnx", "text_encoder.onnx"]).is_some()
            && find_first_existing(dir, &["vector_estimator.int8.onnx", "vector_estimator.onnx"])
                .is_some()
            && find_first_existing(dir, &["vocoder.int8.onnx", "vocoder.onnx"]).is_some()
    })
}

fn supertonic_voices() -> Vec<LocalTtsVoice> {
    (0..10)
        .map(|sid| LocalTtsVoice {
            id: sid.to_string(),
            label: format!("Voice {}", sid),
            gender: Some(if sid <= 4 { "female" } else { "male" }.to_string()),
        })
        .collect()
}

pub(crate) fn list_local_tts_models_in(models_dir: &Path) -> Vec<LocalTtsModel> {
    vec![
        LocalTtsModel {
            id: MATCHA_ZH_MODEL_ID.to_string(),
            display_name: "Matcha 中文女声 (baker)".to_string(),
            family: "matcha".to_string(),
            languages: vec!["zh".to_string()],
            voices: vec![LocalTtsVoice {
                id: "0".to_string(),
                label: "baker".to_string(),
                gender: Some("female".to_string()),
            }],
            installed: resolve_matcha_dir(models_dir).is_some(),
        },
        LocalTtsModel {
            id: PIPER_ZH_MODEL_ID.to_string(),
            display_name: "Piper 中文男声 (chaowen)".to_string(),
            family: "vits".to_string(),
            languages: vec!["zh".to_string()],
            voices: vec![LocalTtsVoice {
                id: "0".to_string(),
                label: "chaowen".to_string(),
                gender: Some("male".to_string()),
            }],
            installed: resolve_piper_dir(models_dir).is_some(),
        },
        LocalTtsModel {
            id: SUPERTONIC_MODEL_ID.to_string(),
            display_name: "Supertonic 3 多语种".to_string(),
            family: "supertonic".to_string(),
            languages: SUPERTONIC_LANGS.iter().map(|s| (*s).to_string()).collect(),
            voices: supertonic_voices(),
            installed: resolve_supertonic_dir(models_dir).is_some(),
        },
    ]
}

/// List supported local TTS models and whether their files are installed.
#[tauri::command]
pub fn tts_list_models() -> Vec<LocalTtsModel> {
    let models_dir = crate::sherpa_onnx_engine::commands::resolved_models_dir();
    list_local_tts_models_in(&models_dir)
}

fn is_chinese_lang(lang: &str) -> bool {
    let lower = lang.trim().to_lowercase();
    lower.starts_with("zh") || matches!(lower.as_str(), "yue" | "wuu" | "cmn")
}

pub(crate) fn pick_installed_model_in(
    models_dir: &Path,
    requested: Option<&str>,
    language: Option<&str>,
) -> Result<(String, PathBuf), String> {
    let resolve_by_id = |id: &str| -> Option<PathBuf> {
        match id {
            MATCHA_ZH_MODEL_ID => resolve_matcha_dir(models_dir),
            PIPER_ZH_MODEL_ID => resolve_piper_dir(models_dir),
            SUPERTONIC_MODEL_ID => resolve_supertonic_dir(models_dir),
            _ => None,
        }
    };

    if let Some(req) = requested.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(dir) = resolve_by_id(req) {
            return Ok((req.to_string(), dir));
        }
        return Err(format!("本地语音合成模型 {} 未安装或文件不完整", req));
    }

    let prefer_zh = language.map(is_chinese_lang).unwrap_or(false);
    let priority: [&str; 3] = if prefer_zh {
        [MATCHA_ZH_MODEL_ID, PIPER_ZH_MODEL_ID, SUPERTONIC_MODEL_ID]
    } else {
        [SUPERTONIC_MODEL_ID, MATCHA_ZH_MODEL_ID, PIPER_ZH_MODEL_ID]
    };

    for id in priority {
        if let Some(dir) = resolve_by_id(id) {
            return Ok((id.to_string(), dir));
        }
    }

    Err("未检测到已安装的本地 TTS 模型，请先下载或导入 Matcha / Piper / Supertonic 模型".to_string())
}

fn build_tts_config(model_id: &str, dir: &Path) -> Result<OfflineTtsConfig, String> {
    let mut cfg = OfflineTtsConfig::default();
    cfg.model.num_threads = 4;
    cfg.model.provider = Some("cpu".to_string());
    cfg.max_num_sentences = 1;

    match model_id {
        PIPER_ZH_MODEL_ID => {
            let lexicon = dir.join("lexicon.txt");
            let data_dir = dir.join("espeak-ng-data");
            cfg.model.vits = OfflineTtsVitsModelConfig {
                model: Some(dir.join("zh_CN-chaowen-medium.onnx").to_string_lossy().into_owned()),
                lexicon: lexicon.is_file().then(|| lexicon.to_string_lossy().into_owned()),
                tokens: Some(dir.join("tokens.txt").to_string_lossy().into_owned()),
                data_dir: data_dir.is_dir().then(|| data_dir.to_string_lossy().into_owned()),
                ..Default::default()
            };
        }
        MATCHA_ZH_MODEL_ID => {
            let dict_dir = dir.join("dict");
            let fsts: Vec<String> = ["phone.fst", "date.fst", "number.fst"]
                .iter()
                .map(|f| dir.join(f))
                .filter(|p| p.is_file())
                .map(|p| p.to_string_lossy().into_owned())
                .collect();
            if !fsts.is_empty() {
                cfg.rule_fsts = Some(fsts.join(","));
            }
            cfg.model.matcha = OfflineTtsMatchaModelConfig {
                acoustic_model: Some(dir.join("model-steps-3.onnx").to_string_lossy().into_owned()),
                vocoder: Some(dir.join("vocoder.onnx").to_string_lossy().into_owned()),
                lexicon: Some(dir.join("lexicon.txt").to_string_lossy().into_owned()),
                tokens: Some(dir.join("tokens.txt").to_string_lossy().into_owned()),
                dict_dir: dict_dir.is_dir().then(|| dict_dir.to_string_lossy().into_owned()),
                ..Default::default()
            };
        }
        SUPERTONIC_MODEL_ID => {
            let dur = find_first_existing(dir, &["duration_predictor.int8.onnx", "duration_predictor.onnx"])
                .ok_or_else(|| "缺少 duration_predictor 模型文件".to_string())?;
            let enc = find_first_existing(dir, &["text_encoder.int8.onnx", "text_encoder.onnx"])
                .ok_or_else(|| "缺少 text_encoder 模型文件".to_string())?;
            let vec = find_first_existing(dir, &["vector_estimator.int8.onnx", "vector_estimator.onnx"])
                .ok_or_else(|| "缺少 vector_estimator 模型文件".to_string())?;
            let voc = find_first_existing(dir, &["vocoder.int8.onnx", "vocoder.onnx"])
                .ok_or_else(|| "缺少 vocoder 模型文件".to_string())?;
            cfg.model.supertonic = OfflineTtsSupertonicModelConfig {
                duration_predictor: Some(dur.to_string_lossy().into_owned()),
                text_encoder: Some(enc.to_string_lossy().into_owned()),
                vector_estimator: Some(vec.to_string_lossy().into_owned()),
                vocoder: Some(voc.to_string_lossy().into_owned()),
                tts_json: Some(dir.join("tts.json").to_string_lossy().into_owned()),
                unicode_indexer: Some(dir.join("unicode_indexer.bin").to_string_lossy().into_owned()),
                voice_style: Some(dir.join("voice.bin").to_string_lossy().into_owned()),
            };
        }
        other => return Err(format!("不支持的本地 TTS 模型: {}", other)),
    }

    Ok(cfg)
}

/// Encode mono f32 PCM samples into a standard 16-bit PCM RIFF WAV byte buffer.
pub(crate) fn encode_wav_pcm16(samples: &[f32], sample_rate: i32) -> Vec<u8> {
    let sr = u32::try_from(sample_rate.max(8000)).unwrap_or(22050);
    let data_bytes = (samples.len() * 2) as u32;
    let riff_size = 36u32.saturating_add(data_bytes);

    let mut out = Vec::with_capacity(44 + data_bytes as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_size.to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes()); // PCM fmt chunk size
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM format
    out.extend_from_slice(&1u16.to_le_bytes()); // mono
    out.extend_from_slice(&sr.to_le_bytes());
    out.extend_from_slice(&(sr * 2).to_le_bytes()); // byte rate
    out.extend_from_slice(&2u16.to_le_bytes()); // block align
    out.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_bytes.to_le_bytes());

    for &s in samples {
        let clamped = s.clamp(-1.0, 1.0);
        let pcm = (clamped * 32767.0).round() as i16;
        out.extend_from_slice(&pcm.to_le_bytes());
    }
    out
}

fn synthesize_blocking(
    text: String,
    voice: Option<String>,
    model: Option<String>,
    language: Option<String>,
) -> Result<TtsSynthesisResult, String> {
    let models_dir = crate::sherpa_onnx_engine::commands::resolved_models_dir();
    let (model_id, model_dir) =
        pick_installed_model_in(&models_dir, model.as_deref(), language.as_deref())?;

    let mut guard = TTS_ENGINE_CACHE
        .lock()
        .map_err(|e| format!("TTS 引擎锁异常: {}", e))?;

    let need_load = match guard.as_ref() {
        Some(cached) => cached.model_id != model_id || cached.model_dir != model_dir,
        None => true,
    };

    if need_load {
        let cfg = build_tts_config(&model_id, &model_dir)?;
        let engine = OfflineTts::create(&cfg)
            .ok_or_else(|| format!("加载本地 TTS 模型失败: {}", model_id))?;
        *guard = Some(CachedTts {
            model_id: model_id.clone(),
            model_dir,
            engine,
        });
    }

    let engine = &guard
        .as_ref()
        .ok_or_else(|| "TTS 引擎未初始化".to_string())?
        .engine;

    let max_sid = (engine.num_speakers() - 1).max(0);
    let sid = voice
        .as_deref()
        .map(str::trim)
        .and_then(|v| v.parse::<i32>().ok())
        .unwrap_or(0)
        .clamp(0, max_sid);

    let extra = if model_id == SUPERTONIC_MODEL_ID {
        language
            .as_deref()
            .map(|l| l.trim().to_lowercase())
            .filter(|l| !l.is_empty() && l != "auto" && SUPERTONIC_LANGS.contains(&l.as_str()))
            .map(|lang| {
                let mut m = HashMap::new();
                m.insert("lang".to_string(), serde_json::Value::String(lang));
                m
            })
    } else {
        None
    };

    let gen_cfg = GenerationConfig {
        sid,
        speed: 1.0,
        extra,
        ..Default::default()
    };

    let audio = engine
        .generate_with_config(&text, &gen_cfg, None::<fn(&[f32], f32) -> bool>)
        .ok_or_else(|| format!("本地 TTS 合成失败 (model={})", model_id))?;

    let wav_bytes = encode_wav_pcm16(audio.samples(), audio.sample_rate());
    if wav_bytes.len() <= 44 {
        return Err("本地 TTS 返回了空音频".to_string());
    }

    Ok(TtsSynthesisResult {
        audio_base64: BASE64.encode(&wav_bytes),
        content_type: "audio/wav".to_string(),
    })
}

/// Synthesize speech locally using an installed `sherpa-onnx` TTS model.
#[tauri::command]
pub async fn tts_synthesize(
    text: String,
    voice: Option<String>,
    model: Option<String>,
    language: Option<String>,
) -> Result<TtsSynthesisResult, String> {
    let text = text.trim().to_string();
    if text.is_empty() {
        return Err("TTS 文本为空".to_string());
    }

    log::info!(
        "🔊 本地 TTS 合成: model={} voice={} lang={} ({} 字)",
        model
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("(auto)"),
        voice
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("0"),
        language
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("(auto)"),
        text.chars().count(),
    );

    let started = std::time::Instant::now();
    let res = tokio::task::spawn_blocking(move || synthesize_blocking(text, voice, model, language))
        .await
        .map_err(|e| format!("TTS 线程异常: {}", e))??;

    log::info!("✅ 本地 TTS 合成完成，用时 {}ms", started.elapsed().as_millis());
    Ok(res)
}

/// Save synthesized TTS audio bytes to a user-selected file path.
#[tauri::command]
pub async fn save_tts_audio(
    app: tauri::AppHandle,
    audio_base64: String,
    suggested_name: String,
    mime: String,
) -> Result<Option<String>, String> {
    let bytes = BASE64
        .decode(&audio_base64)
        .map_err(|e| format!("音频解码失败: {}", e))?;
    if bytes.is_empty() {
        return Err("音频数据为空".to_string());
    }

    let ext = extension_from_mime(&mime);
    let file_name = if suggested_name
        .to_lowercase()
        .ends_with(&format!(".{}", ext))
    {
        suggested_name
    } else {
        format!("{}.{}", suggested_name.trim_end_matches('.'), ext)
    };

    let app_clone = app.clone();
    let path = tokio::task::spawn_blocking(move || {
        app_clone
            .dialog()
            .file()
            .set_file_name(file_name)
            .add_filter("Audio", &[ext.as_str()])
            .blocking_save_file()
    })
    .await
    .map_err(|e| format!("保存对话框失败: {}", e))?;

    match path {
        Some(p) => {
            let path = p.into_path().map_err(|e| e.to_string())?;
            if let Some(parent) = path.parent() {
                if !parent.exists() {
                    std::fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {}", e))?;
                }
            }
            std::fs::write(&path, &bytes).map_err(|e| format!("写入音频失败: {}", e))?;
            log::info!("TTS 音频已保存到 {}", path.display());
            Ok(Some(path.to_string_lossy().to_string()))
        }
        None => Ok(None),
    }
}

fn extension_from_mime(mime: &str) -> String {
    match mime
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_lowercase()
        .as_str()
    {
        "audio/wav" | "audio/x-wav" | "audio/wave" => "wav".to_string(),
        "audio/mp4" | "audio/mp4a-latm" | "audio/x-m4a" => "m4a".to_string(),
        "audio/ogg" | "application/ogg" => "ogg".to_string(),
        "audio/flac" | "audio/x-flac" => "flac".to_string(),
        "audio/aac" => "aac".to_string(),
        "audio/webm" => "webm".to_string(),
        _ => "wav".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn encodes_valid_wav_header_and_pcm16_samples() {
        let wav = encode_wav_pcm16(&[0.0, 1.0, -1.0], 22050);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(wav.len(), 44 + 6);
        assert_eq!(i16::from_le_bytes([wav[44], wav[45]]), 0);
        assert_eq!(i16::from_le_bytes([wav[46], wav[47]]), 32767);
        assert_eq!(i16::from_le_bytes([wav[48], wav[49]]), -32767);
    }

    #[test]
    fn scans_and_picks_local_tts_models_without_network() {
        let dir = tempdir().unwrap();
        let models_dir = dir.path();

        assert!(list_local_tts_models_in(models_dir)
            .iter()
            .all(|m| !m.installed));
        assert!(pick_installed_model_in(models_dir, None, Some("zh")).is_err());

        let piper = models_dir.join(PIPER_ZH_MODEL_ID);
        std::fs::create_dir_all(&piper).unwrap();
        std::fs::write(piper.join("zh_CN-chaowen-medium.onnx"), b"stub").unwrap();
        std::fs::write(piper.join("tokens.txt"), b"stub").unwrap();

        let (picked, _) = pick_installed_model_in(models_dir, None, Some("zh")).unwrap();
        assert_eq!(picked, PIPER_ZH_MODEL_ID);

        let st = models_dir.join(SUPERTONIC_MODEL_ID);
        std::fs::create_dir_all(&st).unwrap();
        for f in [
            "tts.json",
            "unicode_indexer.bin",
            "voice.bin",
            "duration_predictor.int8.onnx",
            "text_encoder.int8.onnx",
            "vector_estimator.int8.onnx",
            "vocoder.int8.onnx",
        ] {
            std::fs::write(st.join(f), b"stub").unwrap();
        }
        let (picked_en, _) = pick_installed_model_in(models_dir, None, Some("en")).unwrap();
        assert_eq!(picked_en, SUPERTONIC_MODEL_ID);
    }
}
