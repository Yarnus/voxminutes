'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeftRight, Copy, Check, ChevronDown, Loader2, X, Volume2, Download, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import type { UnlistenFn } from '@tauri-apps/api/event'
import { Button } from '@/components/ui/button'
import {
  translateText,
  getTranslationEngine,
  setTranslationEngine as ipcSetTranslationEngine,
  getTranslationTargetLang,
  setTranslationTargetLang as ipcSetTranslationTargetLang,
  setTranslationHomeLang,
  onTranslateTextStream,
  ttsListModels,
  ttsSynthesize,
  saveTtsAudio,
} from '@/services/ipc'
import { useTranslatePageStore } from '@/stores/translatePageStore'
import { useLanguageStore } from '@/stores/languageStore'
import { useTtsDefaultVoiceStore } from '@/stores/ttsDefaultVoiceStore'
import { useMessages } from '@/i18n/useMessages'
import { getTranslateTargetLangs, translateTargetLangLabel, defaultTargetLang } from '@/lib/translateTargetLangs'
import { ModelPickerDialog } from '@/components/translate/ModelPickerDialog'
import type { LocalTtsModelInfo, TranslationEngine } from '@/types'

/** 与后端一致的 CJK 启发式：非空白字符中 CJK 占比 > 30% 视为中文 */
function detectIsZh(text: string): boolean {
  const chars = [...text.replace(/\s/g, '')]
  if (chars.length === 0) return false
  const cjk = chars.filter((c) => {
    const u = c.codePointAt(0) ?? 0
    return (u >= 0x4e00 && u <= 0x9fff) || (u >= 0x3400 && u <= 0x4dbf)
  }).length
  return cjk * 10 > chars.length * 3
}

function base64ToBlobUrl(base64: string, mime: string): { url: string; blob: Blob } {
  const byteChars = atob(base64)
  const byteNums = new Array(byteChars.length)
  for (let i = 0; i < byteChars.length; i++) {
    byteNums[i] = byteChars.charCodeAt(i)
  }
  const blob = new Blob([new Uint8Array(byteNums)], { type: mime })
  return { url: URL.createObjectURL(blob), blob }
}

export default function TranslatePage() {
  const t = useMessages()
  const input = useTranslatePageStore((s) => s.input)
  const output = useTranslatePageStore((s) => s.output)
  const targetLang = useTranslatePageStore((s) => s.targetLang)
  const setInput = useTranslatePageStore((s) => s.setInput)
  const setOutput = useTranslatePageStore((s) => s.setOutput)
  const setTargetLang = useTranslatePageStore((s) => s.setTargetLang)

  const [translating, setTranslating] = useState(false)
  const [copied, setCopied] = useState(false)
  const [modelMissing, setModelMissing] = useState(false)
  const [engine, setEngine] = useState<TranslationEngine>('opus')
  const [modelPickerOpen, setModelPickerOpen] = useState(false)

  // 本地 TTS 状态
  const [ttsModels, setTtsModels] = useState<LocalTtsModelInfo[]>([])
  const [ttsLoading, setTtsLoading] = useState<'source' | 'target' | null>(null)
  const [savingAudio, setSavingAudio] = useState(false)
  const [ttsAudio, setTtsAudio] = useState<{
    url: string
    base64: string
    mime: string
    label: string
    fileName: string
  } | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const ttsUrlRef = useRef<string | null>(null)

  const requestIdRef = useRef(0)
  const streamRequestIdRef = useRef<string | null>(null)
  const prevOutputRef = useRef('')

  useEffect(() => {
    let cancelled = false
    ttsListModels()
      .then((list) => {
        if (!cancelled) setTtsModels(list)
      })
      .catch(() => {})
    ;(async () => {
      const home = useLanguageStore.getState().language
      const eng = await getTranslationEngine().catch(() => 'opus' as TranslationEngine)
      if (cancelled) return
      const localEng: TranslationEngine = eng === 'hymt2' ? 'hymt2' : 'opus'
      setEngine(localEng)
      await setTranslationHomeLang(home).catch(() => {})
      const l = await getTranslationTargetLang().catch(() => null)
      if (cancelled || l === null) return
      const target = getTranslateTargetLangs(localEng).includes(l) ? l : defaultTargetLang(home)
      setTargetLang(target)
      if (target !== l) ipcSetTranslationTargetLang(target).catch(() => {})
    })()
    return () => {
      cancelled = true
    }
  }, [setTargetLang])

  useEffect(() => {
    let unlisten: UnlistenFn | null = null
    let cancelled = false
    onTranslateTextStream((e) => {
      if (e.request_id !== streamRequestIdRef.current) return
      setOutput(useTranslatePageStore.getState().output + e.delta)
    }).then((fn) => {
      if (cancelled) fn()
      else unlisten = fn
    })
    return () => {
      cancelled = true
      unlisten?.()
    }
  }, [setOutput])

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

  const currentModelLabel = useMemo(() => {
    if (engine === 'hymt2') return `Hy-MT2${t.mdLocalSuffix}`
    return `OPUS-MT${t.mdLocalSuffix}`
  }, [engine, t])

  const handleTargetLangChange = useCallback(
    (lang: string) => {
      const prev = useTranslatePageStore.getState().targetLang
      setTargetLang(lang)
      ipcSetTranslationTargetLang(lang).catch(() => setTargetLang(prev))
    },
    [setTargetLang],
  )

  const targetLangOptions = useMemo(
    () =>
      getTranslateTargetLangs(engine).map((code) => ({
        code,
        name: translateTargetLangLabel(code, t),
      })),
    [engine, t],
  )

  const inputIsZh = useMemo(() => detectIsZh(input), [input])
  const sourceLabel = input.trim() ? (inputIsZh ? t.trLangZh : t.trLangEn) : t.trAutoDetect
  const targetLabel = translateTargetLangLabel(targetLang, t)
  const showSwap =
    !!input.trim() && ((targetLang === 'en' && inputIsZh) || (targetLang === 'zh' && !inputIsZh))

  const handleSwap = useCallback(() => {
    setInput(output)
    setOutput(input)
  }, [input, output, setInput, setOutput])

  const handleTranslate = useCallback(async () => {
    const text = input.trim()
    if (!text || translating) return
    const requestId = ++requestIdRef.current
    const streamId = crypto.randomUUID()
    streamRequestIdRef.current = streamId
    const prevOutput = useTranslatePageStore.getState().output
    prevOutputRef.current = prevOutput
    setTranslating(true)
    setModelMissing(false)
    setOutput('')
    try {
      const result = await translateText(text, 'auto', targetLang, streamId)
      if (requestId === requestIdRef.current) {
        setOutput(result)
      }
    } catch (e) {
      if (requestId !== requestIdRef.current) return
      setOutput(prevOutput)
      const msg = e instanceof Error ? e.message : String(e)
      if (msg.includes('未安装') || msg.includes('缺失') || msg.includes('not installed')) {
        setModelMissing(true)
      }
      toast.error(t.trTranslateFailed, { description: msg })
    } finally {
      if (streamRequestIdRef.current === streamId) {
        streamRequestIdRef.current = null
      }
      if (requestId === requestIdRef.current) {
        setTranslating(false)
      }
    }
  }, [input, translating, targetLang, setOutput, t])

  const handleCancel = useCallback(() => {
    requestIdRef.current++
    streamRequestIdRef.current = null
    setOutput(prevOutputRef.current)
    setTranslating(false)
  }, [setOutput])

  const handleCopy = useCallback(async () => {
    if (!output) return
    try {
      await navigator.clipboard.writeText(output)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error(t.trCopyFailed)
    }
  }, [output, t])

  const handleTtsPlay = useCallback(
    async (kind: 'source' | 'target') => {
      const text = kind === 'source' ? input : output
      if (!text.trim() || ttsLoading) return
      setTtsLoading(kind)
      try {
        const spokenLang = kind === 'source' ? (inputIsZh ? 'zh' : 'en') : targetLang
        const cfg = useTtsDefaultVoiceStore.getState().resolve(spokenLang, ttsModels)
        const result = await ttsSynthesize(
          text.trim(),
          cfg.voice || undefined,
          cfg.model || undefined,
          spokenLang,
        )
        if (ttsUrlRef.current) URL.revokeObjectURL(ttsUrlRef.current)
        const { url } = base64ToBlobUrl(result.audio_base64, result.content_type)
        ttsUrlRef.current = url
        const label = kind === 'source' ? sourceLabel : targetLabel
        const stamp = Date.now()
        setTtsAudio({
          url,
          base64: result.audio_base64,
          mime: result.content_type,
          label,
          fileName: `vox_tts_${kind}_${stamp}`,
        })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        toast.error(t.trTtsFailed, { description: msg })
      } finally {
        setTtsLoading(null)
      }
    },
    [input, output, ttsLoading, ttsModels, inputIsZh, targetLang, sourceLabel, targetLabel, t],
  )

  const handleTtsDownload = useCallback(async () => {
    if (!ttsAudio || savingAudio) return
    setSavingAudio(true)
    try {
      const path = await saveTtsAudio(ttsAudio.base64, ttsAudio.fileName, ttsAudio.mime)
      if (path) toast.success(t.trTtsSaved.replace('{path}', path))
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      toast.error(t.trTtsFailed, { description: msg })
    } finally {
      setSavingAudio(false)
    }
  }, [ttsAudio, savingAudio, t])

  useEffect(() => {
    if (ttsAudio) {
      audioRef.current?.play().catch(() => {})
    }
  }, [ttsAudio])
  useEffect(
    () => () => {
      if (ttsUrlRef.current) URL.revokeObjectURL(ttsUrlRef.current)
    },
    [],
  )

  return (
    <div className="h-full flex flex-col bg-background px-5 pt-8 pb-5 gap-4 overflow-y-auto custom-scrollbar">
      <header className="shrink-0">
        <h1 className="text-xl font-semibold">{t.trTitle}</h1>
      </header>

      <div className="flex items-center gap-3 shrink-0">
        <span className="text-sm font-medium min-w-[64px] text-center rounded-md bg-muted px-3 py-1.5">
          {sourceLabel}
        </span>
        {showSwap && (
          <Button variant="outline" size="sm" className="gap-1.5" onClick={handleSwap} title={t.trSwapTitle}>
            <ArrowLeftRight className="h-3.5 w-3.5" />
            {t.trSwap}
          </Button>
        )}
        <span className="text-sm font-medium min-w-[64px] text-center rounded-md bg-muted px-3 py-1.5">
          {targetLabel}
        </span>

        <select
          className="h-8 rounded-md border border-input bg-background px-2 text-xs shadow-sm focus:outline-none"
          value={targetLang}
          onChange={(e) => handleTargetLangChange(e.target.value)}
          title={t.trTargetLang}
        >
          {targetLangOptions.map((o) => (
            <option key={o.code} value={o.code}>
              {o.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-2">
          <span className="shrink-0 text-xs text-muted-foreground">{t.trModelLabel}</span>
          <button
            type="button"
            onClick={() => setModelPickerOpen(true)}
            title={t.trPickModel}
            className="flex h-8 max-w-[220px] items-center gap-1.5 rounded-md border border-input bg-background px-2 text-xs shadow-sm hover:text-foreground"
          >
            <span className="truncate">{currentModelLabel}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </button>
        </div>

        <Link
          href="/translate/models"
          title={t.trModelSettings}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground shadow-sm hover:text-foreground"
        >
          <Settings2 className="h-3.5 w-3.5" />
        </Link>

        <div className="flex-1" />

        {translating ? (
          <>
            <Button disabled className="min-w-[96px]">
              <Loader2 className="h-4 w-4 animate-spin" /> {t.trTranslating}
            </Button>
            <Button variant="outline" onClick={handleCancel} className="gap-1">
              <X className="h-4 w-4" />
              {t.comCancel}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={handleTranslate} disabled={!input.trim()} className="min-w-[96px]">
              {t.trTranslate}
            </Button>
            <span className="text-xs text-muted-foreground">{t.trShortcutHint}</span>
          </>
        )}
      </div>

      {modelMissing && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 shrink-0">
          <div className="text-sm font-medium text-amber-800">{t.trModelMissingTitle}</div>
          <div className="mt-0.5 text-sm text-amber-700">
            {t.trModelMissingPre}
            <Link href="/settings" className="text-primary underline">
              {t.trModelMissingLink}
            </Link>
            {t.trModelMissingPost}
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex flex-col min-h-0 rounded-md border bg-card">
          <div className="flex items-center justify-between px-3 py-2 border-b">
            <span className="text-xs font-medium text-muted-foreground">{sourceLabel}</span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground/70">
                {t.trCharCount.replace('{count}', String(input.length))}
              </span>
              <button
                className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 disabled:opacity-40"
                onClick={() => handleTtsPlay('source')}
                disabled={!input.trim() || ttsLoading !== null}
                title={t.trPlaySource}
              >
                {ttsLoading === 'source' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Volume2 className="h-3 w-3" />
                )}
                {ttsLoading === 'source' ? t.trTtsLoading : t.trPlaySource}
              </button>
            </div>
          </div>
          <textarea
            className="flex-1 min-h-[160px] resize-none bg-transparent p-3 text-sm leading-relaxed focus:outline-none custom-scrollbar"
            placeholder={t.trInputPlaceholder}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault()
                handleTranslate()
              }
            }}
          />
        </div>

        <div className="flex flex-col min-h-0 rounded-md border bg-card">
          <div className="flex items-center justify-between px-3 py-2 border-b">
            <span className="text-xs font-medium text-muted-foreground">{targetLabel}</span>
            <div className="flex items-center gap-3">
              <button
                className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 disabled:opacity-40"
                onClick={() => handleTtsPlay('target')}
                disabled={!output || ttsLoading !== null}
                title={t.trPlayTarget}
              >
                {ttsLoading === 'target' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Volume2 className="h-3 w-3" />
                )}
                {ttsLoading === 'target' ? t.trTtsLoading : t.trPlayTarget}
              </button>
              <button
                className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 disabled:opacity-40"
                onClick={handleCopy}
                disabled={!output}
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied ? t.comCopied : t.comCopy}
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-[160px] p-3 text-sm leading-relaxed overflow-y-auto custom-scrollbar whitespace-pre-wrap">
            {output ? (
              output
            ) : translating ? (
              <span className="text-muted-foreground flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t.trTranslating}
              </span>
            ) : (
              <span className="text-muted-foreground/50">{t.trOutputPlaceholder}</span>
            )}
          </div>
        </div>
      </div>

      {ttsAudio && (
        <div className="shrink-0 rounded-md border bg-card p-3 flex items-center gap-3">
          <span className="text-xs font-medium text-muted-foreground shrink-0">{ttsAudio.label}</span>
          <audio ref={audioRef} controls src={ttsAudio.url} className="flex-1 min-w-0 h-9" />
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 shrink-0"
            onClick={handleTtsDownload}
            disabled={savingAudio}
          >
            {savingAudio ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {savingAudio ? t.trTtsSaving : t.comDownload}
          </Button>
        </div>
      )}

      <ModelPickerDialog
        open={modelPickerOpen}
        onOpenChange={setModelPickerOpen}
        value={{ engine }}
        onChange={(next) => {
          if (next.engine) handleEngineChange(next.engine)
        }}
      />
    </div>
  )
}
