'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  onSummaryStream,
  summaryCancel,
  summaryLocalGenerate,
  summarySave,
} from '@/services/ipc'
import { useMessages } from '@/i18n/useMessages'

/** 发起一次本地总结生成所需的参数（prompt 为已拼接转写内容的完整 prompt） */
export interface SummaryGenerateParams {
  method: 'local'
  prompt: string
  localModelId?: string
}

/**
 * 本地总结流式生成共享逻辑：订阅 summary-stream（token 追加 / done 自动保存 / error 提示），
 * 供总结结果面板等使用。requestId 过滤保证多次生成互不串扰。
 */
export function useSummaryGeneration(
  recordingId: string,
  source: 'realtime' | 'offline',
  onSaved?: () => void
) {
  const t = useMessages()
  const tRef = useRef(t)
  useEffect(() => {
    tRef.current = t
  })
  const [result, setResult] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [truncated, setTruncated] = useState(false)
  const [thinkingChars, setThinkingChars] = useState(0)
  const [thinking, setThinking] = useState('')
  const requestIdRef = useRef<string | null>(null)
  const resultRef = useRef('')
  const thinkRef = useRef('')
  const onSavedRef = useRef(onSaved)
  useEffect(() => {
    onSavedRef.current = onSaved
  })

  useEffect(() => {
    let disposed = false
    let unlisten: (() => void) | undefined
    onSummaryStream((e) => {
      if (e.requestId !== requestIdRef.current) return
      if (e.kind === 'thinking') {
        thinkRef.current += e.text
        setThinkingChars(thinkRef.current.length)
        setThinking(thinkRef.current)
        return
      }
      if (e.kind === 'token') {
        resultRef.current += e.text
        setThinkingChars(0)
        setResult(resultRef.current)
        return
      }
      requestIdRef.current = null
      setStreaming(false)
      setTruncated(e.kind === 'done' && e.truncated === true)
      if (e.kind === 'error') {
        toast.error(tRef.current.sumGenFailed.replace('{error}', e.text))
      } else if (resultRef.current.trim()) {
        summarySave(recordingId, source, resultRef.current)
          .then(() => onSavedRef.current?.())
          .catch(() => {})
      }
    })
      .then((u) => {
        if (disposed) u()
        else unlisten = u
      })
      .catch(() => {})
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [recordingId, source])

  const start = useCallback(async (params: SummaryGenerateParams) => {
    const requestId = crypto.randomUUID()
    const invokePromise = summaryLocalGenerate(requestId, params.prompt, {
      maxTokens: 8192,
      modelId: params.localModelId || undefined,
    })
    requestIdRef.current = requestId
    resultRef.current = ''
    thinkRef.current = ''
    setThinkingChars(0)
    setThinking('')
    setResult('')
    setTruncated(false)
    setStreaming(true)
    try {
      await invokePromise
    } catch (e) {
      if (requestIdRef.current === requestId) requestIdRef.current = null
      setStreaming(false)
      toast.error(tRef.current.sumGenFailed.replace('{error}', String(e)))
    }
  }, [])

  const stop = useCallback(() => {
    const requestId = requestIdRef.current
    requestIdRef.current = null
    setStreaming(false)
    if (requestId) summaryCancel(requestId).catch(() => {})
  }, [])

  const reset = useCallback(() => {
    resultRef.current = ''
    thinkRef.current = ''
    setThinkingChars(0)
    setThinking('')
    setResult('')
    setTruncated(false)
  }, [])

  const setContent = useCallback((text: string) => {
    resultRef.current = text
    setResult(text)
  }, [])

  return { result, streaming, thinkingChars, thinking, truncated, start, stop, reset, setContent }
}
