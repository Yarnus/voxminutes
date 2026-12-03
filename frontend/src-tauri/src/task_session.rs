//! Local task session identifier tracking for recording and retranscription tasks.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const PREFIX_RECORDING: &str = "rec";
const PREFIX_RETRANSCRIBE: &str = "re";

static SEQ: AtomicU64 = AtomicU64::new(0);
static CURRENT: Mutex<Option<String>> = Mutex::new(None);

#[cfg(test)]
pub(crate) static TEST_GUARD: Mutex<()> = Mutex::new(());

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn start(prefix: &str) -> String {
    let seq = SEQ.fetch_add(1, Ordering::SeqCst) + 1;
    let id = format!("{prefix}-{:x}-{seq}", now_ms());
    if let Ok(mut cur) = CURRENT.lock() {
        *cur = Some(id.clone());
    }
    id
}

/// Start a recording task session and return its unique identifier.
pub fn start_recording_session() -> String {
    start(PREFIX_RECORDING)
}

/// Start an offline retranscription task session and return its unique identifier.
pub fn start_retranscribe_session() -> String {
    start(PREFIX_RETRANSCRIBE)
}

/// Return the current task session id, or generate a one-off `proc-` id if none is active.
pub fn current_session() -> String {
    if let Ok(cur) = CURRENT.lock() {
        if let Some(id) = cur.as_ref() {
            return id.clone();
        }
    }
    let seq = SEQ.fetch_add(1, Ordering::SeqCst) + 1;
    format!("proc-{:x}-{seq}", now_ms())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lock() -> std::sync::MutexGuard<'static, ()> {
        TEST_GUARD.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn reset() {
        if let Ok(mut cur) = CURRENT.lock() {
            *cur = None;
        }
    }

    #[test]
    fn session_id_is_stable_within_a_task() {
        let _g = lock();
        reset();
        let a = start_recording_session();
        assert_eq!(current_session(), a);
        assert_eq!(current_session(), a);
    }

    #[test]
    fn new_task_takes_over_the_slot() {
        let _g = lock();
        reset();
        let a = start_recording_session();
        assert_eq!(current_session(), a);
        let b = start_retranscribe_session();
        assert_ne!(a, b);
        assert_eq!(current_session(), b);
    }

    #[test]
    fn unstarted_slot_falls_back_to_per_call_id() {
        let _g = lock();
        reset();
        let id = current_session();
        assert!(id.starts_with("proc-"), "unexpected id: {id}");
        assert_ne!(current_session(), id);
    }
}
