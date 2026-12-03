'use client'

import { useEffect, useMemo } from 'react'
import { useAppStore } from '@/state'
import { useMessages } from '@/i18n/useMessages'
import { ModelSelectCard } from '@/components/models/ModelSelectCard'
import { AsrLanguagePicker } from '@/components/models/AsrLanguagePicker'
import { LOCAL_ASR_LANGUAGE_SUPPORT } from '@/lib/asrLanguages'
import { HardDrive } from 'lucide-react'
import { toast } from 'sonner'
import type { ModelInfo } from '@/types'

/** 本地模型名 → 展示名（不含「（本地）」后缀） */
export function localAsrModelLabel(
  name: string,
  t: { recModelXAsr: string; recModelSenseVoice: string },
): string {
  if (name.startsWith('x-asr-')) return t.recModelXAsr
  if (name === 'sense-voice') return t.recModelSenseVoice
  return name
}

/** 使用场景：realtime=实时转录；offline=历史记录离线重识别（只列非流式 SenseVoice） */
export type AsrPickerScene = 'realtime' | 'offline'

export interface AsrModelOptions {
  /** 本地模型（realtime：X-ASR 排第一，SenseVoice 其次；offline：仅 SenseVoice） */
  localModels: ModelInfo[]
  /** 校验候选模型名当前是否可选（本地已下载） */
  isValid: (name: string) => boolean
  /** 默认选择：realtime 为 X-ASR > SenseVoice；offline 为 SenseVoice */
  defaultChoice: () => string
  /** 展示名：本地带（本地）后缀 */
  label: (name: string) => string
  /** 当前模型支持的识别语言规范码（来自 LOCAL_ASR_LANGUAGE_SUPPORT）。 */
  supportedLanguages: (name: string) => string[]
}

/** ASR 模型选项数据源（录音设置弹窗 TAB1 与历史页重识别弹窗共用） */
export function useAsrModelOptions(scene: AsrPickerScene = 'realtime'): AsrModelOptions {
  const t = useMessages()
  const models = useAppStore((s) => s.models)

  // realtime：X-ASR 排第一，其余保持原有顺序（SenseVoice 自然排第二）
  // offline：只保留非流式的 SenseVoice（产品约定：离线重识别只用非流式模型）
  const localModels = useMemo(() => {
    let list = models.filter((m) => !m.hidden && !m.is_remote)
    if (scene === 'offline') list = list.filter((m) => m.name === 'sense-voice')
    return [...list].sort((a, b) => {
      const ax = a.name.startsWith('x-asr-') ? 0 : 1
      const bx = b.name.startsWith('x-asr-') ? 0 : 1
      return ax - bx
    })
  }, [models, scene])

  const isValid = (name: string): boolean => {
    if (!name) return false
    return localModels.some((m) => m.name === name && m.status !== 'Missing')
  }

  const defaultChoice = (): string => {
    if (scene === 'realtime') {
      const xasr = localModels.find((m) => m.name.startsWith('x-asr-') && m.status !== 'Missing')
      if (xasr) return xasr.name
    }
    const sv = localModels.find((m) => m.name === 'sense-voice' && m.status !== 'Missing')
    if (sv) return sv.name
    return ''
  }

  const label = (name: string): string => {
    if (!name) return t.recNoModel
    return localAsrModelLabel(name, t) + t.mdLocalSuffix
  }

  const supportedLanguages = (name: string): string[] => {
    if (!name) return []
    const localKey = name.startsWith('x-asr-') ? 'x-asr' : name
    return LOCAL_ASR_LANGUAGE_SUPPORT[localKey] ?? []
  }

  return { localModels, isValid, defaultChoice, label, supportedLanguages }
}

interface AsrModelPickerProps {
  /** 当前选中的本地模型名 */
  value: string
  onChange: (name: string) => void
  /** 使用场景：realtime（默认）= 实时转录；offline = 历史页离线重识别 */
  scene?: AsrPickerScene
  /** 是否允许直接点击「未下载」的本地模型 */
  allowMissingLocal?: boolean
  /** 识别语言（规范码或 'auto'）；传了 onLanguageChange 才渲染语言下拉 */
  language?: string
  onLanguageChange?: (code: string) => void
}

/** 语音识别模型卡片式选择器（纯本地模型：X-ASR / SenseVoice） */
export function AsrModelPicker({
  value,
  onChange,
  scene = 'realtime',
  allowMissingLocal = false,
  language,
  onLanguageChange,
}: AsrModelPickerProps) {
  const t = useMessages()
  const { localModels, supportedLanguages } = useAsrModelOptions(scene)

  const currentSupported = supportedLanguages(value)
  useEffect(() => {
    if (!onLanguageChange || !language || language === 'auto') return
    if (currentSupported.length === 0) return
    if (!currentSupported.includes(language)) {
      onLanguageChange('auto')
      toast.info(t.recLangResetByModel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, currentSupported.join(',')])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <HardDrive className="h-3.5 w-3.5" />
          {t.recAsrGroupLocal}
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal">{t.recBadgeLocalFree}</span>
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {localModels.map((m) => {
            const missing = m.status === 'Missing'
            const isXAsr = m.name.startsWith('x-asr-')
            const active = value === m.name
            return (
              <ModelSelectCard
                key={m.name}
                title={localAsrModelLabel(m.name, t) + t.mdLocalSuffix}
                description={isXAsr ? t.recXAsrDesc : t.recSenseVoiceDesc}
                badges={[
                  ...(isXAsr
                    ? [
                        { text: t.recRecommended.trim(), tone: 'recommended' as const },
                        { text: t.recBadgeStreaming, tone: 'streaming' as const },
                      ]
                    : [{ text: t.recBadgeBatch, tone: 'batch' as const }]),
                  ...(missing ? [{ text: t.recNotDownloaded, tone: 'batch' as const }] : []),
                ]}
                disabled={missing && !allowMissingLocal}
                active={active}
                onClick={() => onChange(m.name)}
              />
            )
          })}
        </div>
      </div>

      {onLanguageChange && language !== undefined && (
        <AsrLanguagePicker
          value={language}
          onChange={onLanguageChange}
          supported={currentSupported}
        />
      )}
    </div>
  )
}
