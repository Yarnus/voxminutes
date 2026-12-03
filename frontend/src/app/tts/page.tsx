'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Download, HardDrive, Loader2, RotateCcw, Star, Volume2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useMessages } from '@/i18n/useMessages'
import { ttsListModels, ttsSynthesize, saveTtsAudio } from '@/services/ipc'
import {
  ALL_TTS_LANGS,
  CHINESE_LANGS,
  getLangName,
  SUPERTONIC_LANGS,
  useTtsDefaultVoiceStore,
  type LangVoiceConfig,
} from '@/stores/ttsDefaultVoiceStore'
import type { LocalTtsModelInfo } from '@/types'
import { cn } from '@/lib/utils'

function base64ToBlob(base64: string, mime: string): Blob {
  const byteChars = atob(base64)
  const byteNums = new Array(byteChars.length)
  for (let i = 0; i < byteChars.length; i++) {
    byteNums[i] = byteChars.charCodeAt(i)
  }
  return new Blob([new Uint8Array(byteNums)], { type: mime })
}

interface TtsAudio {
  url: string
  base64: string
  mime: string
  label: string
  fileName: string
}

type TabKey = 'synthesize' | 'defaults'

export default function TtsPage() {
  const t = useMessages()
  const [models, setModels] = useState<LocalTtsModelInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<TabKey>('synthesize')

  const [selectedModelId, setSelectedModelId] = useState('')
  const [spokenLang, setSpokenLang] = useState('zh')
  const [voice, setVoice] = useState('0')
  const [text, setText] = useState('')

  const [ttsAudio, setTtsAudio] = useState<TtsAudio | null>(null)
  const [generating, setGenerating] = useState(false)
  const [savingAudio, setSavingAudio] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const urlRef = useRef<string | null>(null)

  const byLang = useTtsDefaultVoiceStore((s) => s.byLang)
  const setForLang = useTtsDefaultVoiceStore((s) => s.setForLang)
  const clearLang = useTtsDefaultVoiceStore((s) => s.clearLang)
  const clearAll = useTtsDefaultVoiceStore((s) => s.clearAll)

  const loadModels = useCallback(() => {
    setLoading(true)
    ttsListModels()
      .then((list) => {
        setModels(list)
        const installed = list.filter((m) => m.installed)
        setSelectedModelId((prev) => {
          if (prev && installed.some((m) => m.id === prev)) return prev
          return installed[0]?.id ?? list[0]?.id ?? ''
        })
      })
      .catch(() => setModels([]))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    loadModels()
  }, [loadModels])

  const selectedModel = useMemo(
    () => models.find((m) => m.id === selectedModelId) ?? models[0],
    [models, selectedModelId],
  )
  const installedModels = useMemo(() => models.filter((m) => m.installed), [models])

  useEffect(() => {
    if (!selectedModel) return
    const allowedLangs =
      selectedModel.family === 'supertonic' ? SUPERTONIC_LANGS : CHINESE_LANGS.slice(0, 1)
    if (!allowedLangs.includes(spokenLang)) {
      setSpokenLang(allowedLangs[0])
    }
    const validVoiceIds = selectedModel.voices.map((v) => v.id)
    if (!validVoiceIds.includes(voice)) {
      setVoice(validVoiceIds[0] ?? '0')
    }
  }, [selectedModel, spokenLang, voice])

  const resolved = useCallback(
    (lang: string): LangVoiceConfig => useTtsDefaultVoiceStore.getState().resolve(lang, models),
    [models],
  )

  useEffect(() => {
    if (ttsAudio && audioRef.current) {
      audioRef.current.play().catch(() => toast.error(t.ttsPlayFailed))
    }
  }, [ttsAudio, t])

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    },
    [],
  )

  const handleGenerate = useCallback(async () => {
    if (!selectedModel?.installed || generating) return
    const content = text.trim()
    if (!content) return
    setGenerating(true)
    try {
      const result = await ttsSynthesize(content, voice || '0', selectedModel.id, spokenLang)
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      const url = URL.createObjectURL(base64ToBlob(result.audio_base64, result.content_type))
      urlRef.current = url
      setTtsAudio({
        url,
        base64: result.audio_base64,
        mime: result.content_type,
        label: `${selectedModel.displayName} · ${voice || '0'}`,
        fileName: `vox_tts_${selectedModel.id}_${Date.now()}`,
      })
    } catch (e) {
      toast.error(t.ttsGenerateFailed, { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setGenerating(false)
    }
  }, [selectedModel, generating, text, voice, spokenLang, t])

  const handleSetDefaultForLang = useCallback(() => {
    if (!selectedModel) return
    setForLang(spokenLang, { model: selectedModel.id, voice: voice || '0' })
    toast.success(
      t.ttsSetDefaultDone.replace('{voice}', `${selectedModel.displayName} · ${voice || '0'}`),
      { description: t.ttsCurrentDefaultFor.replace('{lang}', getLangName(spokenLang)) },
    )
  }, [selectedModel, spokenLang, voice, setForLang, t])

  const handleDownload = useCallback(async () => {
    if (!ttsAudio || savingAudio) return
    setSavingAudio(true)
    try {
      const path = await saveTtsAudio(ttsAudio.base64, ttsAudio.fileName, ttsAudio.mime)
      if (path) toast.success(t.ttsSaved.replace('{path}', path))
    } catch (e) {
      toast.error(t.ttsGenerateFailed, { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setSavingAudio(false)
    }
  }, [ttsAudio, savingAudio, t])

  const modelById = useCallback((id: string) => models.find((m) => m.id === id), [models])

  const langOptionsForModel =
    selectedModel?.family === 'supertonic' ? SUPERTONIC_LANGS : CHINESE_LANGS.slice(0, 1)

  return (
    <div className="h-full flex flex-col bg-background px-5 pt-6 pb-5 gap-4 overflow-y-auto custom-scrollbar">
      <header className="shrink-0 flex items-baseline gap-2 flex-wrap">
        <h1 className="text-xl font-semibold">{t.ttsTitle}</h1>
        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
          {t.recBadgeLocalFree}
        </span>
      </header>

      <section className="shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {models.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setSelectedModelId(m.id)}
            className={cn(
              'rounded-lg border bg-card px-4 py-3 text-left flex flex-col gap-1.5 transition-colors',
              selectedModel?.id === m.id
                ? 'border-primary ring-1 ring-primary/30'
                : 'border-border hover:border-primary/40',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <HardDrive className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="text-sm font-semibold truncate">{m.displayName}</span>
              </div>
              <Badge variant={m.installed ? 'success' : 'secondary'}>
                {m.installed ? t.setInstalled : t.ttsNotSet}
              </Badge>
            </div>
            <div className="text-xs text-muted-foreground">
              {m.languages.length > 1
                ? `${m.languages.length} languages · ${m.voices.length} voices`
                : `${getLangName(m.languages[0] ?? 'zh')} · ${m.voices.length} voice`}
            </div>
          </button>
        ))}
      </section>

      {loading ? (
        <div className="text-sm text-muted-foreground py-6">{t.comLoading}</div>
      ) : (
        <div className="flex flex-col gap-3 min-h-0">
          <div className="flex items-center gap-1 border-b">
            {([
              ['synthesize', t.ttsGenerate],
              ['defaults', t.ttsTabDefaults],
            ] as Array<[TabKey, string]>).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={cn(
                  '-mb-px border-b-2 px-3 py-2 text-xs transition-colors',
                  tab === k
                    ? 'border-primary font-medium text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
            <span className="flex-1" />
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={loadModels}>
              <RotateCcw className="mr-1 h-3 w-3" />
              {t.ttsRetry}
            </Button>
          </div>

          {tab === 'synthesize' && (
            <section className="rounded-lg border bg-card p-4 flex flex-col gap-3">
              {installedModels.length === 0 || !selectedModel?.installed ? (
                <div className="text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md px-4 py-3 flex flex-col gap-1">
                  <span className="font-medium">{t.ttsNoModelsHint}</span>
                  <span className="text-xs text-muted-foreground">
                    models/ 目录中未检测到 {selectedModel?.id ?? 'Matcha / Piper / Supertonic'} 模型文件，可运行 scripts/download-tts-models.sh（或 .ps1）下载本地 TTS 模型。
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-3 flex-wrap">
                    <label className="text-xs text-muted-foreground shrink-0">
                      {t.ttsSpokenLangLabel}
                    </label>
                    <select
                      className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                      value={spokenLang}
                      onChange={(e) => setSpokenLang(e.target.value)}
                    >
                      {langOptionsForModel.map((l) => (
                        <option key={l} value={l}>
                          {getLangName(l)}（{l}）
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {selectedModel.voices.map((v) => {
                        const active = voice === v.id
                        const cfg = resolved(spokenLang)
                        const isDefaultForLang =
                          cfg.model === selectedModel.id && cfg.voice === v.id
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => setVoice(v.id)}
                            disabled={generating}
                            className={cn(
                              'rounded-md border px-2.5 py-2 text-center transition-colors',
                              active
                                ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                                : 'border-border hover:border-primary/40 hover:bg-muted/40',
                            )}
                          >
                            <div className="flex items-center justify-center gap-1">
                              <span className="text-sm font-medium">{v.label}</span>
                              {isDefaultForLang && (
                                <Star className="h-3 w-3 text-primary shrink-0" />
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {v.gender === 'male'
                                ? t.ttsVoiceMale
                                : v.gender === 'female'
                                  ? t.ttsVoiceFemale
                                  : ''}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-muted-foreground flex-1 truncate">
                      {t.ttsCurrentDefaultFor.replace('{lang}', getLangName(spokenLang))}{' '}
                      {resolved(spokenLang).model || t.ttsNotSet}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs gap-1"
                      onClick={handleSetDefaultForLang}
                      disabled={generating}
                    >
                      <Star className="h-3 w-3" />
                      {t.ttsSetDefaultForLang.replace('{lang}', getLangName(spokenLang))}
                    </Button>
                  </div>

                  <div className="flex flex-col gap-2">
                    <textarea
                      className="min-h-[72px] rounded-md border border-input bg-background px-2.5 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      placeholder={t.ttsTextPlaceholder}
                      disabled={generating}
                    />
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={() => setText(t.ttsDemoText)}
                        disabled={generating}
                      >
                        {t.ttsDemoText.slice(0, 6)}…
                      </Button>
                      <span className="flex-1" />
                      <Button
                        size="sm"
                        className="h-8 px-3 text-xs gap-1.5"
                        onClick={handleGenerate}
                        disabled={!text.trim() || generating}
                      >
                        {generating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                        {generating ? t.ttsGenerating : t.ttsGenerate}
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {tab === 'defaults' && (
            <section className="rounded-lg border bg-card p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <p className="text-[11px] text-muted-foreground flex-1 leading-relaxed">
                  {t.ttsDefaultsTabHint}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs shrink-0"
                  onClick={() => {
                    clearAll()
                    toast.success(t.ttsClearAllDone)
                  }}
                >
                  <RotateCcw className="h-3 w-3 mr-1" />
                  {t.ttsClearAllDefaults}
                </Button>
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-muted/30">
                    <th className="text-left py-2 px-3 font-medium text-muted-foreground">
                      {t.ttsDefaultsColLang}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-muted-foreground">
                      {t.ttsDefaultsColModel}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-muted-foreground">
                      {t.ttsDefaultsColVoice}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-muted-foreground">
                      {t.ttsDefaultsColStatus}
                    </th>
                    <th className="text-right py-2 px-3 font-medium text-muted-foreground">
                      {t.ttsDefaultsColActions}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ALL_TTS_LANGS.map((lang) => {
                    const cfg = resolved(lang)
                    const custom = !!byLang[lang]
                    const m = modelById(cfg.model)
                    return (
                      <tr key={lang} className="border-b border-border/40 hover:bg-muted/20">
                        <td className="py-1.5 px-3 font-medium">{getLangName(lang)}</td>
                        <td className="py-1.5 px-3 text-muted-foreground">
                          {m ? m.displayName : cfg.model || '—'}
                        </td>
                        <td className="py-1.5 px-3">{cfg.voice || '—'}</td>
                        <td className="py-1.5 px-3">
                          <span
                            className={cn(
                              'text-[10px] px-1.5 py-0.5 rounded-full',
                              custom
                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
                                : 'bg-muted text-muted-foreground',
                            )}
                          >
                            {custom ? t.ttsStatusCustom : t.ttsStatusDefault}
                          </span>
                        </td>
                        <td className="py-1.5 px-3 text-right">
                          {custom && (
                            <button
                              type="button"
                              className="text-[11px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                              onClick={() => clearLang(lang)}
                            >
                              {t.ttsRestoreDefault}
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}

      {ttsAudio && (
        <div className="shrink-0 rounded-md border bg-card p-3 flex items-center gap-3">
          <span className="text-xs font-medium text-muted-foreground shrink-0 max-w-[220px] truncate">
            {ttsAudio.label}
          </span>
          <audio ref={audioRef} controls src={ttsAudio.url} className="flex-1 min-w-0 h-9" />
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 shrink-0"
            onClick={handleDownload}
            disabled={savingAudio}
          >
            {savingAudio ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {savingAudio ? t.ttsSaving : t.comDownload}
          </Button>
        </div>
      )}
    </div>
  )
}
