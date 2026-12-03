'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { modelDisplayName } from '@/lib/modelDisplay'
import { useMessages } from '@/i18n/useMessages'
import { useLanguageStore } from '@/stores/languageStore'
import {
  composeFullPrompt,
  getBuiltinPrompts,
  loadOutputPrefs,
  loadPrompts,
  loadUserPrompts,
  OUTPUT_LANGUAGES,
  pickUserPrompts,
  resetBuiltinOverride,
  saveCustomPrompts,
  saveOutputPrefs,
  defaultOutputLang,
  type SummaryPromptPreset,
} from '@/lib/summaryPrompts'
import { summaryLocalModels } from '@/services/ipc'
import type { SummaryGenerateParams } from '@/hooks/useSummaryGeneration'
import type { SummaryLocalModelInfo } from '@/types'

const MAX_TRANSCRIPT_CHARS = 24000
const HEAD_CHARS = 16000
const TAIL_CHARS = 6000

interface SummaryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  transcript: string
  onGenerate: (params: SummaryGenerateParams) => void
  promptId?: string
  onPromptChange?: (id: string) => void
}

/** 会议总结配置对话框：使用本地 GGUF 模型 + 模板与 prompt 编辑。 */
export function SummaryDialog({
  open,
  onOpenChange,
  transcript,
  onGenerate,
  promptId: controlledPromptId,
  onPromptChange,
}: SummaryDialogProps) {
  const t = useMessages()
  const language = useLanguageStore((s) => s.language)

  const [prompts, setPrompts] = useState<SummaryPromptPreset[]>([])
  const [innerPromptId, setInnerPromptId] = useState('simple')
  const [promptContent, setPromptContent] = useState('')
  const [editorOpen, setEditorOpen] = useState(true)
  const [outputLang, setOutputLang] = useState('zh')
  const [outputExtra, setOutputExtra] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [newPresetName, setNewPresetName] = useState('')
  const [newPresetContent, setNewPresetContent] = useState('')

  const [localModels, setLocalModels] = useState<SummaryLocalModelInfo[] | null>(null)
  const [localModelId, setLocalModelId] = useState('')

  const promptId = controlledPromptId ?? innerPromptId

  const clip = useMemo(() => {
    if (transcript.length <= MAX_TRANSCRIPT_CHARS) return { text: transcript, truncated: false }
    return {
      text: transcript.slice(0, HEAD_CHARS) + '\n\n……\n\n' + transcript.slice(-TAIL_CHARS),
      truncated: true,
    }
  }, [transcript])

  useEffect(() => {
    if (!open) return
    setPrompts(loadPrompts(language))
    const prefs = loadOutputPrefs(language)
    setOutputLang(prefs.lang)
    setOutputExtra(prefs.extra)
    setEditorOpen(true)
    summaryLocalModels()
      .then((models) => {
        setLocalModels(models)
        setLocalModelId((prev) =>
          prev && models.some((m) => m.id === prev && m.installed)
            ? prev
            : (models.find((m) => m.installed)?.id ?? '')
        )
      })
      .catch(() => setLocalModels([]))
  }, [open, language])

  useEffect(() => {
    if (!open) return
    const preset = prompts.find((p) => p.id === promptId)
    if (preset) setPromptContent(preset.content)
  }, [open, promptId, prompts])

  const handlePromptChange = (id: string) => {
    if (onPromptChange) onPromptChange(id)
    else setInnerPromptId(id)
  }

  useEffect(() => {
    if (!open || prompts.length === 0) return
    if (!prompts.some((p) => p.id === promptId)) handlePromptChange(prompts[0].id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prompts, promptId])

  const handleSaveOutputPrefs = () => {
    saveOutputPrefs({ lang: outputLang, extra: outputExtra.trim() })
    toast.success(t.sumPresetSaved)
  }
  const handleResetOutputPrefs = () => {
    const prefs = { lang: defaultOutputLang(language), extra: '' }
    saveOutputPrefs(prefs)
    setOutputLang(prefs.lang)
    setOutputExtra(prefs.extra)
    toast.success(t.sumPresetSaved)
  }

  const handleSavePrompt = () => {
    const next = loadPrompts(language).map((p) => (p.id === promptId ? { ...p, content: promptContent } : p))
    saveCustomPrompts(pickUserPrompts(next, language))
    setPrompts(next)
    setEditorOpen(false)
    toast.success(t.sumPresetSaved)
  }

  const handleAddPreset = () => {
    const name = newPresetName.trim()
    const content = newPresetContent.trim()
    if (!name || !content) return
    const preset: SummaryPromptPreset = { id: `custom-${crypto.randomUUID()}`, name, content }
    saveCustomPrompts([...loadUserPrompts(language), preset])
    setPrompts(loadPrompts(language))
    setNewPresetName('')
    setNewPresetContent('')
    setAddOpen(false)
    handlePromptChange(preset.id)
    toast.success(t.sumPresetSaved)
  }

  const handleDeletePreset = () => {
    saveCustomPrompts(loadUserPrompts(language).filter((p) => p.id !== promptId))
    setPrompts(loadPrompts(language))
    setEditorOpen(false)
    handlePromptChange('simple')
  }

  const handleResetPreset = () => {
    resetBuiltinOverride(promptId, language)
    setPrompts(loadPrompts(language))
  }

  const currentPreset = prompts.find((p) => p.id === promptId)
  const isCustomPreset = !!currentPreset && !currentPreset.builtin
  const builtinOrig = currentPreset?.builtin
    ? getBuiltinPrompts(language).find((b) => b.id === promptId)
    : undefined
  const hasPresetOverride =
    !!builtinOrig &&
    !!currentPreset &&
    (builtinOrig.content !== currentPreset.content || builtinOrig.name !== currentPreset.name)

  const installedLocalModels = useMemo(() => (localModels ?? []).filter((m) => m.installed), [localModels])
  const canGenerate = !!clip.text.trim() && installedLocalModels.length > 0

  const handleGenerate = () => {
    if (!canGenerate) return
    onGenerate({
      method: 'local',
      prompt: composeFullPrompt(promptContent, clip.text, { lang: outputLang, extra: outputExtra }),
      localModelId: localModelId || undefined,
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-base">{t.sumDialogTitle}</DialogTitle>
        </DialogHeader>

        <div className="shrink-0 rounded-md border border-border/60 bg-muted/20 px-3 py-2">
          {localModels === null ? (
            <p className="text-xs text-muted-foreground">{t.comLoading}</p>
          ) : installedLocalModels.length === 0 ? (
            <div className="flex items-center justify-between gap-2 rounded-md border border-primary/20 bg-primary/5 px-4 py-3">
              <span className="text-sm">{t.sumLocalNotInstalled}</span>
              <Button variant="outline" size="sm" className="shrink-0" asChild>
                <Link href="/settings" onClick={() => onOpenChange(false)}>
                  {t.sumDownloadInSettings}
                </Link>
              </Button>
            </div>
          ) : installedLocalModels.length === 1 ? (
            <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground truncate">
              {t.sumLocalModel}
              {` · ${modelDisplayName(installedLocalModels[0].id, t, installedLocalModels[0].displayName)}`}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-xs text-muted-foreground">{t.sumLocalModel}</span>
              <Select value={localModelId} onValueChange={setLocalModelId}>
                <SelectTrigger className="h-8 flex-1 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {installedLocalModels.map((m) => (
                    <SelectItem key={m.id} value={m.id} className="text-xs">
                      {modelDisplayName(m.id, t, m.displayName)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-3 pr-1">
          <div className="shrink-0 flex items-center gap-2">
            <span className="shrink-0 text-xs text-muted-foreground">{t.sumPromptPreset}</span>
            <Select value={promptId} onValueChange={handlePromptChange}>
              <SelectTrigger className="h-8 flex-1 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {prompts.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="ghost" size="sm" className="shrink-0" onClick={() => setEditorOpen((v) => !v)}>
              {t.sumPromptEdit}
            </Button>
            <Button variant="ghost" size="sm" className="shrink-0" onClick={() => setAddOpen((v) => !v)}>
              {t.sumAddPreset}
            </Button>
          </div>
          {editorOpen && (
            <div className="shrink-0">
              <textarea
                className="w-full min-h-[140px] rounded-md border border-input bg-background px-3 py-2 text-xs leading-relaxed shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
                value={promptContent}
                onChange={(e) => setPromptContent(e.target.value)}
              />
              <div className="mt-1.5 flex justify-end gap-2">
                {isCustomPreset && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={handleDeletePreset}
                  >
                    {t.comDelete}
                  </Button>
                )}
                {hasPresetOverride && (
                  <Button variant="ghost" size="sm" onClick={handleResetPreset}>
                    {t.sumResetPreset}
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={handleSavePrompt}>
                  {t.comSave}
                </Button>
              </div>
            </div>
          )}

          <div className="shrink-0 rounded-md border border-dashed border-border bg-muted/30 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium">{t.sumOutputLanguageLabel}</span>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={handleResetOutputPrefs}>
                  {t.sumResetPreset}
                </Button>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={handleSaveOutputPrefs}>
                  {t.comSave}
                </Button>
              </div>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{t.sumOutputLanguageHint}</p>
            <Select value={outputLang} onValueChange={setOutputLang}>
              <SelectTrigger className="mt-1.5 h-8 w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OUTPUT_LANGUAGES.map((l) => (
                  <SelectItem key={l.id} value={l.id} className="text-xs">
                    {l.nativeName} ({l.englishName})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="mt-2 text-xs font-medium">{t.sumExtraLabel}</div>
            <textarea
              className="mt-1 w-full min-h-[40px] rounded-md border border-input bg-background px-2.5 py-1.5 text-xs leading-relaxed shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
              value={outputExtra}
              placeholder={t.sumExtraPlaceholder}
              onChange={(e) => setOutputExtra(e.target.value)}
            />
          </div>
          {addOpen && (
            <div className="shrink-0 flex flex-col gap-1.5">
              <Input
                className="h-8 text-xs"
                value={newPresetName}
                placeholder={t.sumPresetName}
                onChange={(e) => setNewPresetName(e.target.value)}
              />
              <textarea
                className="w-full min-h-[100px] rounded-md border border-input bg-background px-3 py-2 text-xs leading-relaxed shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
                value={newPresetContent}
                placeholder={t.sumSourcePlaceholder}
                onChange={(e) => setNewPresetContent(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setAddOpen(false)}>
                  {t.comCancel}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!newPresetName.trim() || !newPresetContent.trim()}
                  onClick={handleAddPreset}
                >
                  {t.comSave}
                </Button>
              </div>
            </div>
          )}

          {clip.truncated && (
            <p className="shrink-0 text-[11px] text-muted-foreground">{t.sumTruncated}</p>
          )}
        </div>

        <div className="shrink-0 flex items-center justify-end gap-2">
          <Button size="sm" disabled={!canGenerate} onClick={handleGenerate}>
            {t.sumGenerate}
          </Button>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t.comClose}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
