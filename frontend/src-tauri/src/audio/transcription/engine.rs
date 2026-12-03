use super::provider::TranscriptionProvider;
use super::x_asr_provider::XAsrProvider;
use log::info;
use std::sync::Arc;
use tauri::{AppHandle, Manager, Runtime};

pub enum TranscriptionEngine {
    Provider(Arc<dyn TranscriptionProvider>),
}

impl TranscriptionEngine {
    pub async fn is_model_loaded(&self) -> bool {
        match self {
            Self::Provider(provider) => provider.is_model_loaded().await,
        }
    }

    pub async fn get_current_model(&self) -> Option<String> {
        match self {
            Self::Provider(provider) => provider.get_current_model().await,
        }
    }

    pub fn provider_name(&self) -> &str {
        match self {
            Self::Provider(provider) => provider.provider_name(),
        }
    }

    /// Set chunk context for the next transcription call.
    /// Used by streaming providers to emit partial results with correct metadata.
    pub fn set_chunk_context(
        &self,
        sequence_id: u64,
        chunk_start_time: f64,
        audio_start_time: f64,
        audio_end_time: f64,
        duration: f64,
    ) {
        match self {
            Self::Provider(provider) => provider.set_chunk_context(
                sequence_id,
                chunk_start_time,
                audio_start_time,
                audio_end_time,
                duration,
            ),
        }
    }
}

async fn load_transcript_config<R: Runtime>(
    app: &AppHandle<R>,
) -> crate::api::api::TranscriptConfig {
    match crate::api::api::api_get_transcript_config(app.clone(), app.clone().state(), None).await
    {
        Ok(Some(config)) => {
            info!(
                "📝 Transcript config - provider: {}, model: {}",
                config.provider, config.model
            );
            config
        }
        Ok(None) | Err(_) => {
            info!("📝 No transcript config found, defaulting to sherpaonnx/sense-voice");
            crate::api::api::TranscriptConfig {
                provider: "sherpaonnx".to_string(),
                model: "sense-voice".to_string(),
                api_key: None,
            }
        }
    }
}

fn ensure_local_asr_config(config: &crate::api::api::TranscriptConfig) -> Result<(), String> {
    if config.model.trim().is_empty() {
        return Err("未选择本地语音识别模型，请先到设置页下载或导入本地模型。".to_string());
    }
    let is_xasr = config.model.starts_with("x-asr-");
    if !is_xasr && config.provider != "sherpaonnx" && config.provider != "x-asr" {
        return Err(format!(
            "不支持的语音识别引擎 '{}'：当前仅支持本地模型（sherpaonnx / x-asr）。",
            config.provider
        ));
    }
    Ok(())
}

pub async fn validate_transcription_model_ready<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<(), String> {
    let config = load_transcript_config(app).await;
    ensure_local_asr_config(&config)?;

    if config.model.starts_with("x-asr-") {
        info!("🔍 Validating X-ASR model: {}", config.model);
        if !crate::sherpa_onnx_engine::commands::is_xasr_engine_loaded() {
            crate::sherpa_onnx_engine::commands::sherpa_onnx_load_model(config.model.clone())
                .await
                .map_err(|e| format!("X-ASR model loading failed: {}", e))?;
        }
        info!("✅ X-ASR ready (Rust-native)");
        return Ok(());
    }

    info!("🔍 Validating Sherpa-ONNX model...");
    if let Err(e) = crate::sherpa_onnx_engine::commands::sherpa_onnx_init().await {
        return Err(format!("Failed to init Sherpa-ONNX: {}", e));
    }
    if !crate::sherpa_onnx_engine::commands::sherpa_onnx_is_model_loaded()
        .await
        .unwrap_or(false)
    {
        info!("🔧 Auto-loading Sherpa-ONNX model: {}", config.model);
        crate::sherpa_onnx_engine::commands::sherpa_onnx_load_model(config.model.clone())
            .await
            .map_err(|e| format!("Failed to load Sherpa-ONNX model '{}': {}", config.model, e))?;
    }
    info!("✅ Sherpa-ONNX model ready");
    Ok(())
}

pub async fn get_or_init_transcription_engine<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<TranscriptionEngine, String> {
    let config = load_transcript_config(app).await;
    ensure_local_asr_config(&config)?;

    if config.model.starts_with("x-asr-") {
        info!(
            "🦊 Initializing X-ASR streaming transcription engine (Rust-native): {}",
            config.model
        );
        if !crate::sherpa_onnx_engine::commands::is_xasr_engine_loaded() {
            crate::sherpa_onnx_engine::commands::sherpa_onnx_load_model(config.model.clone())
                .await
                .map_err(|e| format!("Failed to load X-ASR model: {}", e))?;
        }
        let engine = crate::sherpa_onnx_engine::commands::get_or_init_xasr_engine()
            .map_err(|e| format!("X-ASR engine not ready: {}", e))?;
        let provider = XAsrProvider::new_with_engine(config.model.clone(), engine);
        info!("✅ X-ASR provider ready (Rust-native OnlineRecognizer)");
        return Ok(TranscriptionEngine::Provider(Arc::new(provider)));
    }

    info!("🦊 Initializing Sherpa-ONNX native transcription engine");
    if !crate::sherpa_onnx_engine::commands::sherpa_onnx_is_model_loaded()
        .await
        .unwrap_or(false)
    {
        info!("🔧 Auto-loading Sherpa-ONNX model: {}", config.model);
        crate::sherpa_onnx_engine::commands::sherpa_onnx_load_model(config.model.clone())
            .await
            .map_err(|e| format!("Failed to load Sherpa-ONNX model: {}", e))?;
    }
    let engine = crate::sherpa_onnx_engine::commands::get_or_init_engine()
        .map_err(|e| format!("Sherpa-ONNX engine not ready: {}", e))?;
    let provider =
        crate::audio::transcription::sherpa_onnx_provider::SherpaOnnxProvider::new(engine);
    info!("✅ Sherpa-ONNX provider ready");
    Ok(TranscriptionEngine::Provider(Arc::new(provider)))
}

#[cfg(test)]
mod tests {
    use super::ensure_local_asr_config;
    use crate::api::api::TranscriptConfig;

    #[test]
    fn rejects_empty_or_remote_asr_config() {
        let empty = TranscriptConfig {
            provider: "sherpaonnx".to_string(),
            model: String::new(),
            api_key: None,
        };
        assert!(ensure_local_asr_config(&empty).is_err());

        let remote = TranscriptConfig {
            provider: "remote-qwen3-asr".to_string(),
            model: "qwen3-asr-remote-streaming".to_string(),
            api_key: None,
        };
        assert!(ensure_local_asr_config(&remote).is_err());
    }

    #[test]
    fn accepts_local_sherpa_and_xasr_configs() {
        let sv = TranscriptConfig {
            provider: "sherpaonnx".to_string(),
            model: "sense-voice".to_string(),
            api_key: None,
        };
        assert!(ensure_local_asr_config(&sv).is_ok());

        let xasr = TranscriptConfig {
            provider: "x-asr".to_string(),
            model: "x-asr-480ms".to_string(),
            api_key: None,
        };
        assert!(ensure_local_asr_config(&xasr).is_ok());
    }
}
