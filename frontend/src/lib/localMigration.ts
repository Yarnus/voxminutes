/**
 * Idempotent frontend `localStorage` migration from legacy cloud/remote versions
 * to local-only mode.
 *
 * Cleans only legacy remote/account/third-party keys by exact key name — never
 * calls `localStorage.clear()`, preserving user prompts, language, and output prefs.
 */

const KEYS_TO_REMOVE = [
  'vox:lowCreditBanner.muted',
  'vox:importantNotice.dismissed',
  'voxminutes-ai-web-sites',
] as const

const LAST_ASR_MODEL_KEY = 'vox.lastAsrModel'
const SUMMARY_METHOD_ORDER_KEY = 'voxminutes-summary-method-order'
const TTS_VOICE_KEY = 'voxminutes-tts-default-voice'
const TTS_VOICE_BY_LANG_KEY = 'voxminutes-tts-default-voice-by-lang'

function isRemoteAsrModel(value: string): boolean {
  return value === 'remote' || value.startsWith('qwen3-asr-remote')
}

function isLegacyCloudTtsModel(modelId: string): boolean {
  return (
    modelId.startsWith('mimo-') ||
    modelId === 'supertonic-3' ||
    modelId.startsWith('qwen-')
  )
}

let didRun = false

export function runLocalOnlyStorageMigration(force = false): void {
  if (typeof window === 'undefined') return
  if (didRun && !force) return
  didRun = true
  try {
    const ls = window.localStorage
    for (const key of KEYS_TO_REMOVE) {
      ls.removeItem(key)
    }

    const lastAsr = ls.getItem(LAST_ASR_MODEL_KEY)
    if (lastAsr && isRemoteAsrModel(lastAsr)) {
      ls.removeItem(LAST_ASR_MODEL_KEY)
    }

    const methodOrderRaw = ls.getItem(SUMMARY_METHOD_ORDER_KEY)
    if (methodOrderRaw) {
      try {
        const parsed: unknown = JSON.parse(methodOrderRaw)
        if (Array.isArray(parsed)) {
          const localOnly = parsed.filter((item) => item === 'local')
          if (localOnly.length === 0) {
            ls.removeItem(SUMMARY_METHOD_ORDER_KEY)
          } else if (localOnly.length !== parsed.length) {
            ls.setItem(SUMMARY_METHOD_ORDER_KEY, JSON.stringify(localOnly))
          }
        } else {
          ls.removeItem(SUMMARY_METHOD_ORDER_KEY)
        }
      } catch {
        ls.removeItem(SUMMARY_METHOD_ORDER_KEY)
      }
    }

    const ttsVoiceRaw = ls.getItem(TTS_VOICE_KEY)
    if (ttsVoiceRaw) {
      try {
        const parsed: unknown = JSON.parse(ttsVoiceRaw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const filtered: Record<string, string> = {}
          let changed = false
          for (const [modelId, voice] of Object.entries(parsed as Record<string, unknown>)) {
            if (isLegacyCloudTtsModel(modelId)) {
              changed = true
            } else if (typeof voice === 'string') {
              filtered[modelId] = voice
            }
          }
          if (Object.keys(filtered).length === 0) {
            ls.removeItem(TTS_VOICE_KEY)
          } else if (changed) {
            ls.setItem(TTS_VOICE_KEY, JSON.stringify(filtered))
          }
        } else {
          ls.removeItem(TTS_VOICE_KEY)
        }
      } catch {
        ls.removeItem(TTS_VOICE_KEY)
      }
    }

    const ttsByLangRaw = ls.getItem(TTS_VOICE_BY_LANG_KEY)
    if (ttsByLangRaw) {
      try {
        const parsed: unknown = JSON.parse(ttsByLangRaw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const filtered: Record<string, unknown> = {}
          let changed = false
          for (const [lang, cfg] of Object.entries(parsed as Record<string, unknown>)) {
            const model = (cfg as { model?: unknown } | null)?.model
            if (typeof model === 'string' && isLegacyCloudTtsModel(model)) {
              changed = true
            } else if (typeof model === 'string' && model) {
              filtered[lang] = cfg
            } else {
              changed = true
            }
          }
          if (Object.keys(filtered).length === 0) {
            ls.removeItem(TTS_VOICE_BY_LANG_KEY)
          } else if (changed) {
            ls.setItem(TTS_VOICE_BY_LANG_KEY, JSON.stringify(filtered))
          }
        } else {
          ls.removeItem(TTS_VOICE_BY_LANG_KEY)
        }
      } catch {
        ls.removeItem(TTS_VOICE_BY_LANG_KEY)
      }
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
}
