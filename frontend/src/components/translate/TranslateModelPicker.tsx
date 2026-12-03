'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { HardDrive } from 'lucide-react'
import { getDownloadableModels } from '@/services/ipc'
import { useMessages } from '@/i18n/useMessages'
import { availableTranslationEngines } from '@/lib/translationEngines'
import { ModelSelectCard } from '@/components/models/ModelSelectCard'
import type { DownloadableModelInfo, TranslationEngine } from '@/types'

export interface TranslateModelValue {
  engine: TranslationEngine
}

export interface TranslateModelPickerProps {
  value: TranslateModelValue
  onChange: (next: Partial<TranslateModelValue>) => void
}

/** 本地翻译模型选择器：OPUS-MT / Hy-MT2。 */
export function TranslateModelPicker({ value, onChange }: TranslateModelPickerProps) {
  const t = useMessages()
  const [translationModels, setTranslationModels] = useState<DownloadableModelInfo[] | null>(null)

  useEffect(() => {
    getDownloadableModels()
      .then(setTranslationModels)
      .catch(() => setTranslationModels([]))
  }, [])

  const localEngines = translationModels === null ? [] : availableTranslationEngines(translationModels)

  if (translationModels !== null && localEngines.length === 0) {
    return (
      <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
        <div className="font-medium">{t.trModelMissingTitle}</div>
        <div className="mt-0.5">
          {t.trModelMissingPre}
          <Link href="/settings" className="text-primary underline">
            {t.trModelMissingLink}
          </Link>
          {t.trModelMissingPost}
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <HardDrive className="h-3.5 w-3.5" />
        {t.recAsrGroupLocal}
        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal">{t.recBadgeLocalFree}</span>
      </span>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {localEngines.includes('opus') && (
          <ModelSelectCard
            title={`OPUS-MT${t.mdLocalSuffix}`}
            description={t.trOpusDesc}
            badges={[{ text: t.recBadgeLocalFree, tone: 'local' }]}
            active={value.engine === 'opus'}
            onClick={() => onChange({ engine: 'opus' })}
          />
        )}
        {localEngines.includes('hymt2') && (
          <ModelSelectCard
            title={`Hy-MT2${t.mdLocalSuffix}`}
            description={t.trHymt2Desc}
            badges={[{ text: t.recBadgeLocalFree, tone: 'local' }]}
            active={value.engine === 'hymt2'}
            onClick={() => onChange({ engine: 'hymt2' })}
          />
        )}
      </div>
    </div>
  )
}
