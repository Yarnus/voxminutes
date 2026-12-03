'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  apiGetSettings,
  apiSaveSetting,
  sherpaOnnxGetModelsDirectory,
  setModelsDirectoryCustom,
  openExternalUrl,
  getBuildInfo,
} from '@/services/ipc'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useMessages } from '@/i18n/useMessages'
import { useLanguageStore } from '@/stores/languageStore'
import { useModelDownload } from '@/hooks/useModelDownload'
import { LanguageTabs } from '@/components/LanguageTabs'
import { SourceLinksPanel } from '@/components/models/SourceLinks'
import { formatSize, stageText, modelGroup, modelDesc, modelDisplayName } from '@/lib/modelDisplay'
import { privacyPolicyUrl, termsOfServiceUrl, LEGAL_CONSENT_SETTING_KEY } from '@/lib/site'

export const OPEN_WELCOME_EVENT = 'vox:open-welcome'

const DISABLED_KEY = 'welcome.disabled'
const SEEN_BUILD_KEY = 'welcome.seen_build'
const TOTAL_STEPS = 2

const ASR_OPTIONS: string[][] = [['x-asr-480ms'], ['sense-voice']]
const TRANSLATE_OPTIONS: string[][] = [['opus-mt-zh-en', 'opus-mt-en-zh'], ['hy-mt2-1.8b-q4_k_m']]
const SUMMARY_OPTIONS: string[][] = [
  ['qwen2.5-3b-instruct-q4_k_m'],
  ['qwen3-4b-instruct-2507-q4_k_m'],
  ['gemma-3-4b-it-q4_k_m'],
]

export async function getWelcomeDisabled(): Promise<boolean> {
  const settings = await apiGetSettings().catch(() => ({} as Record<string, string>))
  return !!settings[DISABLED_KEY]
}
export async function setWelcomeDisabled(disabled: boolean): Promise<void> {
  await apiSaveSetting(DISABLED_KEY, disabled ? 'true' : null).catch(() => {})
}

/** 本地离线欢迎弹窗：步骤 0 欢迎词 + 语言 + 条款确认；步骤 1 本地模型目录与下载/导入。 */
export function WelcomeDialog() {
  const t = useMessages()
  const lang = useLanguageStore((s) => s.language)
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)
  const [consentChecked, setConsentChecked] = useState(false)
  const [dontShow, setDontShow] = useState(false)
  const [linksOpen, setLinksOpen] = useState<Record<string, boolean>>({})
  const [modelsDir, setModelsDir] = useState('')
  const {
    models,
    progressMap,
    startDownload,
    cancelDownload,
    importModel,
    importModelFolder,
    isModelBusy,
  } = useModelDownload()

  const seenBuildRef = useRef('')

  useEffect(() => {
    let disposed = false

    const init = async () => {
      try {
        const settings = await apiGetSettings()
        const disabled = !!settings[DISABLED_KEY]
        let buildChanged = false
        try {
          const info = await getBuildInfo()
          const cur = String(info.exeModifiedUnix ?? '')
          buildChanged = !!cur && settings[SEEN_BUILD_KEY] !== cur
          if (buildChanged) seenBuildRef.current = cur
        } catch {}
        if (disposed) return
        setDontShow(disabled)
        setConsentChecked(Boolean(settings[LEGAL_CONSENT_SETTING_KEY]))
        if (!disabled || buildChanged) setOpen(true)
      } catch {}

      sherpaOnnxGetModelsDirectory()
        .then((dir) => !disposed && setModelsDir(dir))
        .catch(() => {})
    }

    void init()

    const onReopen = () => {
      setStep(0)
      setOpen(true)
    }
    window.addEventListener(OPEN_WELCOME_EVENT, onReopen)
    return () => {
      disposed = true
      window.removeEventListener(OPEN_WELCOME_EVENT, onReopen)
    }
  }, [])

  const finish = useCallback(() => {
    apiSaveSetting('onboarding.completed', 'true').catch(() => {})
    apiSaveSetting(DISABLED_KEY, 'true').catch(() => {})
    if (seenBuildRef.current) {
      apiSaveSetting(SEEN_BUILD_KEY, seenBuildRef.current).catch(() => {})
    }
    setDontShow(true)
    setOpen(false)
    setStep(0)
  }, [])

  const handleToggleDontShow = (next: boolean) => {
    setDontShow(next)
    apiSaveSetting(DISABLED_KEY, next ? 'true' : null).catch(() => {})
  }

  const recordConsentOnce = useCallback(() => {
    void (async () => {
      try {
        const settings = await apiGetSettings()
        if (settings[LEGAL_CONSENT_SETTING_KEY]) return
        await apiSaveSetting(LEGAL_CONSENT_SETTING_KEY, new Date().toISOString())
      } catch {}
    })()
  }, [])

  const handleConsentChange = (next: boolean) => {
    setConsentChecked(next)
    if (next) recordConsentOnce()
  }

  const canClose = step > 0 || consentChecked
  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (next) {
        setOpen(true)
        return
      }
      if (canClose) finish()
    },
    [canClose, finish],
  )

  const handleChangeModelsDir = async () => {
    try {
      const selected = await openDialog({ directory: true, title: t.setModelDir })
      if (!selected) return
      const dir = typeof selected === 'string' ? selected : selected?.[0]
      if (!dir) return
      const effective = await setModelsDirectoryCustom(dir)
      setModelsDir(effective)
    } catch {}
  }

  const downloadAll = (ids: string[]) => {
    ids.forEach((id) => startDownload(id))
  }

  const asrInstalled = models.some((m) => modelGroup(m.id) === 'asr' && m.installed)

  const renderOption = (ids: string[], customTitle?: string) => {
    const infos = ids.map((id) => models.find((m) => m.id === id))
    if (infos.some((m) => !m)) return null
    const list = infos as NonNullable<(typeof infos)[number]>[]
    const installed = list.every((m) => m.installed)
    const busyInfo = list.find((m) => isModelBusy(m))
    const progress = busyInfo ? progressMap[busyInfo.id] : undefined
    const totalSize = list.reduce((sum, m) => sum + (m.size_bytes || 0), 0)
    const title = customTitle ?? modelDisplayName(ids[0], t, list[0].display_name)
    const desc = modelDesc(ids[0], t)

    return (
      <div key={ids.join('+')} className="rounded-md border border-border/60 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="truncate text-sm font-medium">{title}</div>
            {formatSize(totalSize) && (
              <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">{formatSize(totalSize)}</div>
            )}
            {desc && <div className="mt-0.5 text-xs text-muted-foreground">{desc}</div>}
          </div>
          {installed ? (
            <Badge variant="success">{t.setInstalled}</Badge>
          ) : busyInfo ? (
            <Button variant="outline" size="sm" onClick={() => cancelDownload(busyInfo.id)}>
              {t.comCancel}
            </Button>
          ) : (
            <>
              {ids.length === 1 && (
                <>
                  <Button variant="outline" size="sm" onClick={() => importModel(ids[0])}>
                    {t.setImport}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => importModelFolder(ids[0])}>
                    {t.setImportFolder}
                  </Button>
                </>
              )}
              <Button size="sm" onClick={() => downloadAll(ids)}>
                {t.comDownload}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                onClick={() => setLinksOpen((prev) => ({ ...prev, [ids[0]]: !prev[ids[0]] }))}
              >
                {t.setLinks}
              </Button>
            </>
          )}
        </div>
        {linksOpen[ids[0]] && !installed && (
          <SourceLinksPanel
            model={list[0]}
            disabled={!!busyInfo}
            onUseSource={(i) => startDownload(ids[0], i)}
          />
        )}
        {busyInfo && (
          <div className="mt-2">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: `${Math.min(100, Math.max(0, progress?.percent ?? 0))}%` }}
              />
            </div>
            <div className="mt-1 text-xs tabular-nums text-muted-foreground">
              {progress ? stageText(progress, t) : t.setDownloadingPending}
            </div>
          </div>
        )}
      </div>
    )
  }

  const stepIndicator = t.onbStepIndicator
    .replace('{n}', String(step + 1))
    .replace('{total}', String(TOTAL_STEPS))

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        hideClose={!canClose}
        className="max-w-2xl max-h-[85vh] overflow-y-auto custom-scrollbar"
      >
        {step === 0 && (
          <>
            <DialogHeader>
              <div className="mb-2 flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-primary flex items-center justify-center shrink-0 overflow-hidden">
                  <svg width="18" height="13" viewBox="0 0 20 14" fill="none">
                    <rect x="0" y="6" width="3" height="8" rx="1" fill="white" />
                    <rect x="4.25" y="0" width="3" height="14" rx="1" fill="white" />
                    <rect x="8.5" y="4" width="3" height="10" rx="1" fill="white" />
                    <rect x="12.75" y="0" width="3" height="14" rx="1" fill="white" />
                    <rect x="17" y="5" width="3" height="9" rx="1" fill="white" />
                  </svg>
                </div>
                <DialogTitle>{t.welDefaultTitle}</DialogTitle>
              </div>
              <DialogDescription className="whitespace-pre-wrap text-sm leading-normal max-h-[28vh] overflow-y-auto custom-scrollbar pr-1">
                {t.welDefaultBody.replace(/\n{2,}/g, '\n')}
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col items-center gap-1.5 rounded-md border border-border/60 py-3">
              <LanguageTabs />
              <p className="text-xs text-muted-foreground">{t.welChooseLanguage}</p>
            </div>

            <label className="flex cursor-pointer items-start justify-center gap-1.5 text-center text-[11px] leading-relaxed text-muted-foreground">
              <input
                type="checkbox"
                className="mt-[3px] h-3 w-3 shrink-0 accent-primary"
                checked={consentChecked}
                onChange={(e) => handleConsentChange(e.target.checked)}
              />
              <span>
                {t.welConsentCheck}{' '}
                <button
                  type="button"
                  className="underline underline-offset-2 hover:text-foreground"
                  onClick={(e) => {
                    e.preventDefault()
                    void openExternalUrl(termsOfServiceUrl(lang)).catch(() => {})
                  }}
                >
                  {t.welTermsLink}
                </button>{' '}
                {t.welConsentJoin}{' '}
                <button
                  type="button"
                  className="underline underline-offset-2 hover:text-foreground"
                  onClick={(e) => {
                    e.preventDefault()
                    void openExternalUrl(privacyPolicyUrl(lang)).catch(() => {})
                  }}
                >
                  {t.welPrivacyLink}
                </button>
              </span>
            </label>

            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground/70">{stepIndicator}</span>
              <Button disabled={!consentChecked} onClick={() => setStep(1)}>
                {t.onbNext}
              </Button>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <DialogHeader>
              <DialogTitle>{t.onbStepLocalModelsTitle}</DialogTitle>
              <DialogDescription>{t.onbStepLocalModelsDesc}</DialogDescription>
            </DialogHeader>
            {!asrInstalled && (
              <p className="text-xs text-muted-foreground">{t.welNoAsrHint}</p>
            )}
            <div className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-2">
              <span className="text-xs text-muted-foreground shrink-0">{t.setModelDir}</span>
              <span className="flex-1 min-w-0 truncate text-xs text-muted-foreground">{modelsDir || t.comLoading}</span>
              <Button variant="outline" size="sm" className="shrink-0" onClick={handleChangeModelsDir}>
                {t.setModelDirChange}
              </Button>
            </div>
            <div className="flex max-h-[48vh] flex-col gap-4 overflow-y-auto pr-1">
              <div>
                <h4 className="mb-2 text-sm font-medium">{t.setGroupAsr}</h4>
                <div className="flex flex-col gap-3">{ASR_OPTIONS.map((ids) => renderOption(ids))}</div>
              </div>
              <div>
                <h4 className="mb-2 text-sm font-medium">{t.setGroupTranslate}</h4>
                <div className="flex flex-col gap-3">
                  {renderOption(TRANSLATE_OPTIONS[0], t.onbOpusPairTitle)}
                  {renderOption(TRANSLATE_OPTIONS[1])}
                </div>
              </div>
              <div>
                <h4 className="mb-2 text-sm font-medium">{t.setGroupSummary}</h4>
                <div className="flex flex-col gap-3">{SUMMARY_OPTIONS.map((ids) => renderOption(ids))}</div>
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={dontShow}
                  onChange={(e) => handleToggleDontShow(e.target.checked)}
                  className="h-3.5 w-3.5"
                />
                {t.welDontShowAgain}
              </label>
              <div className="flex items-center gap-3">
                <Button variant="ghost" onClick={() => setStep(0)}>
                  {t.onbBack}
                </Button>
                <span className="text-xs text-muted-foreground/70">{stepIndicator}</span>
                <Button onClick={finish}>{t.onbFinish}</Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
