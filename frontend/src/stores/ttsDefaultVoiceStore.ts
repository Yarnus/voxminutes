'use client'

import { create } from 'zustand'
import type { LocalTtsModelInfo } from '@/types'

// 按语种记录本地 TTS 默认音色偏好（语言码 -> { model, voice }）。

const STORAGE_KEY = 'voxminutes-tts-default-voice-by-lang'

export interface LangVoiceConfig {
  model: string
  voice: string
}

const LEGACY_CLOUD_MODELS = new Set(['mimo-v2.5-tts', 'mimo-v2.5-tts-voicedesign', 'supertonic-3'])

function loadFromStorage(): Record<string, LangVoiceConfig> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const out: Record<string, LangVoiceConfig> = {}
    for (const [lang, cfg] of Object.entries(parsed as Record<string, unknown>)) {
      const c = cfg as Partial<LangVoiceConfig>
      if (c && typeof c.model === 'string' && c.model && !LEGACY_CLOUD_MODELS.has(c.model)) {
        out[lang] = {
          model: c.model,
          voice: typeof c.voice === 'string' ? c.voice : '',
        }
      }
    }
    return out
  } catch {
    return {}
  }
}

function saveToStorage(data: Record<string, LangVoiceConfig>) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // ignore
  }
}

export const SUPERTONIC_LANGS = [
  'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'hi', 'vi', 'it',
  'nl', 'pl', 'tr', 'uk', 'id', 'sv', 'da', 'fi', 'el', 'hu', 'ro',
  'cs', 'sk', 'sl', 'bg', 'hr', 'lt', 'lv', 'et',
]

export const CHINESE_LANGS = ['zh', 'yue', 'wuu', 'cmn']

const LANG_NAMES: Record<string, string> = {
  zh: '中文', yue: '粤语', en: 'English', ja: '日本語', ko: '한국어',
  fr: 'Français', de: 'Deutsch', es: 'Español', ru: 'Русский', ar: 'العربية',
  pt: 'Português', it: 'Italiano', tr: 'Türkçe', vi: 'Tiếng Việt',
  id: 'Bahasa Indonesia', hi: 'हिन्दी', pl: 'Polski', cs: 'Čeština',
  nl: 'Nederlands', sv: 'Svenska', da: 'Dansk', fi: 'Suomi', el: 'Ελληνικά',
  hu: 'Magyar', ro: 'Română', sk: 'Slovenčina', sl: 'Slovenščina',
  bg: 'Български', hr: 'Hrvatski', lt: 'Lietuvių', lv: 'Latviešu',
  et: 'Eesti', uk: 'Українська', th: 'ไทย', ms: 'Bahasa Melayu', tl: 'Filipino',
}

export function getLangName(code: string): string {
  return LANG_NAMES[code] || code
}

export const ALL_TTS_LANGS: string[] = [...CHINESE_LANGS.slice(0, 1), ...SUPERTONIC_LANGS]

export function isChineseLang(lang: string): boolean {
  return CHINESE_LANGS.includes(lang) || lang.startsWith('zh')
}

export function canUseSupertonic(lang: string): boolean {
  return !isChineseLang(lang) && SUPERTONIC_LANGS.includes(lang)
}

export const SUPERTONIC_DEFAULT_SID = '0'

export function defaultConfigForLang(lang: string, models: LocalTtsModelInfo[]): LangVoiceConfig {
  const isInstalled = (id: string) => models.some((m) => m.id === id && m.installed)
  if (isChineseLang(lang)) {
    if (isInstalled('matcha-icefall-zh-baker')) {
      return { model: 'matcha-icefall-zh-baker', voice: '0' }
    }
    if (isInstalled('vits-piper-zh_CN-chaowen-medium')) {
      return { model: 'vits-piper-zh_CN-chaowen-medium', voice: '0' }
    }
    return { model: '', voice: '' }
  }
  if (canUseSupertonic(lang) && isInstalled('supertonic')) {
    return { model: 'supertonic', voice: SUPERTONIC_DEFAULT_SID }
  }
  const anyInstalled = models.find((m) => m.installed)
  return anyInstalled ? { model: anyInstalled.id, voice: '0' } : { model: '', voice: '' }
}

interface TtsDefaultVoiceStore {
  byLang: Record<string, LangVoiceConfig>
  resolve: (lang: string, models: LocalTtsModelInfo[]) => LangVoiceConfig
  isCustom: (lang: string) => boolean
  setForLang: (lang: string, cfg: LangVoiceConfig) => void
  clearLang: (lang: string) => void
  clearAll: () => void
}

export const useTtsDefaultVoiceStore = create<TtsDefaultVoiceStore>((set, get) => ({
  byLang: loadFromStorage(),

  resolve: (lang, models) => {
    const custom = get().byLang[lang]
    if (custom) return custom
    return defaultConfigForLang(lang, models)
  },

  isCustom: (lang) => !!get().byLang[lang],

  setForLang: (lang, cfg) => {
    set((state) => {
      const next = { ...state.byLang, [lang]: cfg }
      saveToStorage(next)
      return { byLang: next }
    })
  },

  clearLang: (lang) => {
    set((state) => {
      const next = { ...state.byLang }
      delete next[lang]
      saveToStorage(next)
      return { byLang: next }
    })
  },

  clearAll: () => {
    saveToStorage({})
    set({ byLang: {} })
  },
}))
