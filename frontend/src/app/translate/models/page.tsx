'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import {
  getTranslationEngine,
  setTranslationEngine as ipcSetTranslationEngine,
  setTranslationTargetLang as ipcSetTranslationTargetLang,
  ttsListModels,
} from '@/services/ipc'
import { useTranslatePageStore } from '@/stores/translatePageStore'
import { useLanguageStore } from '@/stores/languageStore'
import {
  useTtsDefaultVoiceStore,
  getLangName,
  defaultConfigForLang,
} from '@/stores/ttsDefaultVoiceStore'
import { useMessages } from '@/i18n/useMessages'
import { defaultTargetLang, getTranslateTargetLangs } from '@/lib/translateTargetLangs'
import { TranslateModelPicker } from '@/components/translate/TranslateModelPicker'
import type { LocalTtsModelInfo, TranslationEngine } from '@/types'

/** 翻译「模型与设置」子页面：选择本地翻译模型 + 查看当前目标语言默认本地 TTS 音色。 */
export default function TranslateModelsPage() {
  const t = useMessages()
  const setTargetLang = useTranslatePageStore((s) => s.setTargetLang)
  const targetLang = useTranslatePageStore((s) => s.targetLang)

  const [engine, setEngine] = useState<TranslationEngine>('opus')
  const [ttsModels, setTtsModels] = useState<LocalTtsModelInfo[]>([])

  const byLang = useTtsDefaultVoiceStore((s) => s.byLang)
  const ttsDefault = useMemo(
    () => byLang[targetLang] ?? defaultConfigForLang(targetLang, ttsModels),
    [byLang, targetLang, ttsModels],
  )

  useEffect(() => {
    getTranslationEngine()
      .then((e) => setEngine(e === 'hymt2' ? 'hymt2' : 'opus'))
      .catch(() => {})
    ttsListModels().then(setTtsModels).catch(() => {})
  }, [])

  const handleEngineChange = useCallback(
    (next: TranslationEngine) => {
      setEngine((prev) => {
        ipcSetTranslationEngine(next).catch(() => setEngine(prev))
        return next
      })
      const home = useLanguageStore.getState().language
      if (!getTranslateTargetLangs(next).includes(useTranslatePageStore.getState().targetLang)) {
        const fallback = defaultTargetLang(home)
        setTargetLang(fallback)
        ipcSetTranslationTargetLang(fallback).catch(() => {})
      }
    },
    [setTargetLang],
  )

  return (
    <div className="h-full flex flex-col bg-background px-5 pt-8 pb-5 gap-5 overflow-y-auto custom-scrollbar">
      <header className="shrink-0 flex items-center gap-3">
        <Link
          href="/translate"
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t.trBackToTranslate}
        </Link>
        <h1 className="text-xl font-semibold">{t.trModelSettings}</h1>
      </header>

      <section className="shrink-0 flex flex-col gap-2">
        <h2 className="text-sm font-medium">{t.trTranslateModelsTitle}</h2>
        <TranslateModelPicker
          value={{ engine }}
          onChange={(next) => {
            if (next.engine) handleEngineChange(next.engine)
          }}
        />
      </section>

      <section className="shrink-0 flex flex-col gap-2">
        <h2 className="text-sm font-medium">{t.trTtsSection}</h2>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>
            {t.trDefaultVoice}（{getLangName(targetLang)}）：
            {ttsDefault.model
              ? `${ttsDefault.model}${ttsDefault.voice ? ` · ${ttsDefault.voice}` : ''}`
              : t.trVoiceProviderDefault}
          </span>
          <Link href="/tts" className="text-primary hover:underline">
            {t.trGotoTtsPage}
          </Link>
        </div>
      </section>
    </div>
  )
}
