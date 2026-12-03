// audio/transcription/mod.rs
//
// Local transcription module: Provider abstraction, engine management, and worker pool.

pub mod engine;
pub mod flow;
pub mod provider;
pub mod sherpa_onnx_provider;
pub mod worker;
pub mod x_asr_provider;

pub use engine::{
    get_or_init_transcription_engine, validate_transcription_model_ready, TranscriptionEngine,
};
pub use provider::{TranscriptResult, TranscriptionError, TranscriptionProvider};
pub use worker::{
    reset_speech_detected_flag, start_transcription_task, start_transcription_task_with_engine,
    TranscriptUpdate,
};
