'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import { FileText, History, Settings, Minus, Square, X, Copy, Languages, Eraser, Volume2 } from 'lucide-react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useMessages } from '@/i18n/useMessages'
import { useModelLoadingToasts } from '@/hooks/useModelLoadingToasts'
import { useTranscripts } from '@/hooks/useTranscripts'
import { useRecordingStateSync } from '@/hooks/useRecordingStateSync'
import { useTranscriptionErrorToasts } from '@/hooks/useTranscriptionErrorToasts'
import { useRetranscriptionEvents } from '@/hooks/useRetranscriptionEvents'
import { useRecordingTimer } from '@/hooks/useRecorder'
import { WelcomeDialog } from '@/components/onboarding/WelcomeDialog'
import { clearAllModelBackends } from '@/services/ipc'
import { useAppStore } from '@/state'
import { useTranslatePageStore } from '@/stores/translatePageStore'
import { runLocalOnlyStorageMigration } from '@/lib/localMigration'
runLocalOnlyStorageMigration()
import '@/services/logger'

const NAV_ITEMS = [
  { href: '/', msgKey: 'navTranscribe', icon: FileText },
  { href: '/history', msgKey: 'navHistory', icon: History },
  { href: '/translate', msgKey: 'navTranslate', icon: Languages },
  { href: '/tts', msgKey: 'navTts', icon: Volume2 },
  { href: '/settings', msgKey: 'navSettings', icon: Settings },
] as const

const appWindow = () => getCurrentWindow()

function formatDuration(totalSeconds: number): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  return `${pad(h)}:${pad(m)}:${pad(s)}`
}

function WindowControls() {
  const [maximized, setMaximized] = useState(false)
  const t = useMessages()

  useEffect(() => {
    appWindow().isMaximized().then(setMaximized).catch(() => {})
    const unlisten = appWindow().onResized(() => {
      appWindow().isMaximized().then(setMaximized).catch(() => {})
    })
    return () => {
      unlisten.then((fn) => fn()).catch(() => {})
    }
  }, [])

  return (
    <div className="flex items-center self-stretch">
      <button
        className="h-full w-11 flex items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        onClick={() => appWindow().minimize().catch(() => {})}
        title={t.winMinimize}
      >
        <Minus className="h-4 w-4" />
      </button>
      <button
        className="h-full w-11 flex items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        onClick={() => appWindow().toggleMaximize().catch(() => {})}
        title={maximized ? t.winRestore : t.winMaximize}
      >
        {maximized ? <Copy className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
      </button>
      <button
        className="h-full w-11 flex items-center justify-center text-muted-foreground transition-colors hover:bg-destructive hover:text-white"
        onClick={() => appWindow().close().catch(() => {})}
        title={t.winClose}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

export function AppShell({ children }: { children: React.ReactNode }) {
  runLocalOnlyStorageMigration()
  const router = useRouter()
  const rawPathname = usePathname()
  const pathname = rawPathname.replace(/\/$/, '') || '/'
  const t = useMessages()
  useModelLoadingToasts()
  useTranscriptionErrorToasts()
  useTranscripts()
  useRecordingStateSync()
  useRetranscriptionEvents()

  const [version, setVersion] = useState('')
  useEffect(() => {
    getVersion().then(setVersion).catch(() => {})
  }, [])

  const isRecording = useAppStore((s) => s.isRecording)
  const recordingDuration = useAppStore((s) => s.recordingDuration)
  useRecordingTimer()

  const handleClearMemory = async () => {
    const recording = useAppStore.getState().isRecording
    useAppStore.getState().clearTranscripts()
    useTranslatePageStore.getState().setInput('')
    useTranslatePageStore.getState().setOutput('')
    if (recording) {
      toast.success(t.setClearTextDone)
      return
    }
    try {
      await clearAllModelBackends()
      toast.success(t.setClearAllDone)
    } catch (e) {
      toast.error(t.setClearFailed.replace('{error}', String(e)))
    }
  }

  return (
    <div className="flex flex-col h-screen bg-background border border-border">
      <header
        data-tauri-drag-region
        className="flex items-center justify-between pl-4 h-12 border-b border-border/60 shrink-0 bg-card/50 backdrop-blur-sm select-none"
      >
        <div data-tauri-drag-region className="flex items-center gap-4 min-w-0">
          <div data-tauri-drag-region className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-primary flex items-center justify-center shrink-0 overflow-hidden">
              <svg width="13" height="10" viewBox="0 0 20 14" fill="none">
                <rect x="0" y="6" width="3" height="8" rx="1" fill="white" />
                <rect x="4.25" y="0" width="3" height="14" rx="1" fill="white" />
                <rect x="8.5" y="4" width="3" height="10" rx="1" fill="white" />
                <rect x="12.75" y="0" width="3" height="14" rx="1" fill="white" />
                <rect x="17" y="5" width="3" height="9" rx="1" fill="white" />
              </svg>
            </div>
            <h1 data-tauri-drag-region className="text-sm font-semibold tracking-tight text-foreground/90">
              VoxMinutes
            </h1>
          </div>

          <nav data-tauri-drag-region className="flex items-center gap-0.5">
            {NAV_ITEMS.map(({ href, msgKey, icon: Icon }) => (
              <Button
                key={href}
                variant={pathname === href ? 'secondary' : 'ghost'}
                size="sm"
                className="h-8"
                asChild
              >
                <Link href={href}>
                  <Icon className="h-3.5 w-3.5 mr-1.5" /> {t[msgKey]}
                </Link>
              </Button>
            ))}
          </nav>
        </div>

        <div data-tauri-drag-region className="flex items-center gap-3 self-stretch">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 px-2 gap-1.5 text-xs"
            onClick={handleClearMemory}
            title={t.setClearMemoryHint}
          >
            <Eraser className="h-3.5 w-3.5" />
            {t.setClearMemoryShort}
          </Button>
          <WindowControls />
        </div>
      </header>

      <main className="flex-1 overflow-hidden relative">{children}</main>

      <WelcomeDialog />

      <footer className="shrink-0 h-8 flex items-center justify-end gap-3 border-t border-border/60 bg-card/50 backdrop-blur-sm select-none px-4 min-w-0">
        {isRecording && (
          <button
            type="button"
            onClick={() => router.push('/')}
            className="flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium text-red-600 transition-colors hover:bg-muted dark:text-red-400"
            title={t.recBackToLive}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-red-500 animate-pulse" />
            <span className="tabular-nums">{formatDuration(recordingDuration)}</span>
            <span>{t.recLiveTranscribing}</span>
          </button>
        )}
        {version && (
          <span className="text-[10px] tabular-nums text-muted-foreground/60">v{version}</span>
        )}
      </footer>
    </div>
  )
}
