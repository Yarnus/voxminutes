//! Local meeting-summary backend (via `llama-helper` sidecar) and per-recording
//! summary markdown files stored next to the audio.

pub mod local;
pub mod storage;

pub use local::{summary_cancel, summary_local_generate};
pub use storage::{summary_load, summary_save};
