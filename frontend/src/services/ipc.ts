// VoxMinutes MVP IPC 层 —— 只包含 MVP 后端命令
import { invoke } from '@tauri-apps/api/core'
import { listen as tauriListen, UnlistenFn } from '@tauri-apps/api/event'
import type {
  TranscriptSegment,
  TranscriptUpdate,
  AudioDevice,
  DefaultDevicesInfo,
  ModelInfo,
  DownloadableModelInfo,
  ModelDownloadProgress,
  RecordingListItem,
  RecordingDetails,
  RecordingSegment,
  PaginatedSegmentsResponse,
  SearchTranscriptResult,
  RecordingPreferences,
  AudioFileInfo,
  ImportProgress,
  ImportResult,
  ImportError,
  ImportWarning,
  RetranscriptionProgress,
  RetranscriptionResult,
  RetranscriptionError,
  RetranscriptionPartial,
  AudioLevelUpdate,
  TranslateUpdate,
  TranslateTextStreamEvent,
  TranslationDirection,
  TranslateTargetLang,
  TranslationEngine,
  SummaryStreamEvent,
  SummaryLocalModelInfo,
  ModelLoadingEvent,
  ImportModelResult,
  TtsSynthesisResult,
  MergedRecordingResult,
} from '@/types'

// ── 事件监听安全包装 ──────────────────────────────────────────────────────────
// Tauri 的 listen 返回的 unlisten 是 async 函数，重复调用（React StrictMode 双
// 挂载 / 组件重渲染清理竞态）会抛 `listeners[eventId].handlerId` 未定义错误。
// 这里包一层：unlisten 只执行一次，且吞掉同步异常与异步 rejection。

import type { EventName, EventCallback, Options } from '@tauri-apps/api/event'

function listen<T>(
  event: EventName,
  handler: EventCallback<T>,
  options?: Options,
): Promise<UnlistenFn> {
  return tauriListen<T>(event, handler, options).then((raw) => {
    let called = false
    return () => {
      if (called) return
      called = true
      try {
        const r = raw() as unknown
        if (r && typeof (r as Promise<void>).catch === 'function') {
          ;(r as Promise<void>).catch(() => {})
        }
      } catch {
        // 重复 unlisten：忽略
      }
    }
  })
}

// ── 录音控制 ──────────────────────────────────────────────────────────────────

export async function startRecording(
  meetingName: string,
  micDeviceName?: string | null,
  systemDeviceName?: string | null
): Promise<void> {
  return invoke('start_recording', {
    micDeviceName: micDeviceName ?? null,
    systemDeviceName: systemDeviceName ?? null,
    meetingName,
  })
}

export async function stopRecording(savePath: string): Promise<void> {
  return invoke('stop_recording', { args: { save_path: savePath } })
}

export async function pauseRecording(): Promise<void> {
  return invoke('pause_recording')
}

export async function resumeRecording(): Promise<void> {
  return invoke('resume_recording')
}

export async function isRecording(): Promise<boolean> {
  return invoke<boolean>('is_recording')
}

export async function getRecordingState(): Promise<{
  is_recording: boolean
  is_paused: boolean
  is_active: boolean
  is_waiting_for_device?: boolean
  recording_duration: number | null
  active_duration: number | null
}> {
  return invoke('get_recording_state')
}

export async function getMeetingFolderPath(): Promise<string | null> {
  return invoke<string | null>('get_meeting_folder_path')
}

export async function getRecordingMeetingName(): Promise<string | null> {
  return invoke<string | null>('get_recording_meeting_name')
}

export async function setMicMute(enabled: boolean): Promise<boolean> {
  return invoke<boolean>('set_mic_mute', { enabled })
}

export async function getMicMute(): Promise<boolean> {
  return invoke<boolean>('get_mic_mute')
}

export async function toggleMicMute(): Promise<boolean> {
  return invoke<boolean>('toggle_mic_mute')
}

// ── 音频设备 ──────────────────────────────────────────────────────────────────

export async function listAudioDevices(): Promise<AudioDevice[]> {
  return invoke<AudioDevice[]>('get_audio_devices')
}

export async function getDefaultAudioDevices(): Promise<DefaultDevicesInfo> {
  return invoke<DefaultDevicesInfo>('get_default_audio_devices')
}

export async function openSystemSoundSettings(): Promise<void> {
  return invoke('open_system_sound_settings')
}

export async function triggerMicrophonePermission(): Promise<boolean> {
  return invoke<boolean>('trigger_microphone_permission')
}

// ── ASR 模型 ──────────────────────────────────────────────────────────────────

export async function sherpaOnnxGetModels(): Promise<ModelInfo[]> {
  return invoke<ModelInfo[]>('sherpa_onnx_get_models')
}

export async function sherpaOnnxLoadModel(modelName: string): Promise<void> {
  return invoke('sherpa_onnx_load_model', { modelName })
}

export async function sherpaOnnxIsModelLoaded(): Promise<boolean> {
  return invoke<boolean>('sherpa_onnx_is_model_loaded')
}

export async function sherpaOnnxGetCurrentModel(): Promise<string | null> {
  return invoke<string | null>('sherpa_onnx_get_current_model')
}

export async function sherpaOnnxGetModelsDirectory(): Promise<string> {
  return invoke<string>('sherpa_onnx_get_models_directory')
}

/** 修改模型存放目录，立即生效并返回生效路径。 */
export async function setModelsDirectoryCustom(dir: string): Promise<string> {
  return invoke<string>('set_models_directory_custom', { dir })
}

// ── 模型下载 ──────────────────────────────────────────────────────────────────

export async function getDownloadableModels(): Promise<DownloadableModelInfo[]> {
  return invoke<DownloadableModelInfo[]>('get_downloadable_models')
}

export async function downloadModel(modelId: string, sourceIndex?: number): Promise<void> {
  return invoke('download_model', { modelId, sourceIndex: sourceIndex ?? null })
}

export async function cancelModelDownload(modelId: string): Promise<void> {
  return invoke('cancel_model_download', { modelId })
}

export async function deleteModel(modelId: string): Promise<void> {
  return invoke('delete_model', { modelId })
}

/** 一键清除所有模型后台（ASR/翻译/总结 LLM），释放内存。 */
export async function clearAllModelBackends(): Promise<void> {
  return invoke('clear_all_model_backends')
}

/** 从本地文件/文件夹导入模型；后端弹原生选择框，进度走 model-download-progress 事件。 */
export async function importModelFile(modelId: string): Promise<ImportModelResult> {
  return invoke<ImportModelResult>('import_model_file', { modelId })
}

/** 导入一个已解压好的模型文件夹（任意模型类型）。 */
export async function importModelFolder(modelId: string): Promise<ImportModelResult> {
  return invoke<ImportModelResult>('import_model_folder', { modelId })
}

export function onModelDownloadProgress(
  callback: (progress: ModelDownloadProgress) => void
): Promise<UnlistenFn> {
  return listen<ModelDownloadProgress>('model-download-progress', (event) => callback(event.payload))
}

/** 监听模型实际加载的开始/完成/失败（model-loading 事件）。 */
export function onModelLoading(callback: (e: ModelLoadingEvent) => void): Promise<UnlistenFn> {
  return listen<ModelLoadingEvent>('model-loading', (event) => callback(event.payload))
}

// ── 历史记录 ──────────────────────────────────────────────────────────────────

export async function apiGetRecordings(): Promise<RecordingListItem[]> {
  return invoke<RecordingListItem[]>('api_get_recordings', { authToken: null })
}

export async function apiGetRecording(recordingId: string): Promise<RecordingDetails> {
  return invoke<RecordingDetails>('api_get_recording', { recordingId, authToken: null })
}

export async function apiGetRecordingSegments(
  recordingId: string,
  limit = 500,
  offset = 0,
  source?: string
): Promise<PaginatedSegmentsResponse> {
  return invoke<PaginatedSegmentsResponse>('api_get_recording_segments', {
    recordingId,
    limit,
    offset,
    source: source ?? null,
  })
}

export async function apiDeleteRecording(recordingId: string): Promise<void> {
  return invoke('api_delete_recording', { recordingId, authToken: null })
}

/**
 * 合并多个录音工程：音频拼接 + 转写段按时间偏移衔接，生成一个新工程。
 * markerTemplate 为交界标记段模板（占位符 {n} {title} {time}），由 i18n 提供。
 */
export async function apiMergeRecordings(
  recordingIds: string[],
  title: string | null,
  deleteSources: boolean,
  markerTemplate?: string | null
): Promise<MergedRecordingResult> {
  return invoke<MergedRecordingResult>('api_merge_recordings', {
    recordingIds,
    title,
    deleteSources,
    markerTemplate: markerTemplate ?? null,
  })
}

export async function apiSaveRecordingTitle(recordingId: string, title: string): Promise<void> {
  return invoke('api_save_recording_title', { recordingId, title, authToken: null })
}

/** 保存一次录音的转录结果（停止录音后调用）。start_ms/end_ms 单位为毫秒。 */
export async function apiSaveTranscript(
  recordingTitle: string,
  segments: Array<{
    id: string
    text: string
    timestamp?: string
    start_ms?: number
    end_ms?: number
    duration?: number
    speaker?: string
    source?: string
    translation?: string
  }>,
  folderPath?: string | null
): Promise<{ status: string; message: string; recording_id: string }> {
  return invoke('api_save_transcript', {
    recordingTitle,
    segments,
    folderPath: folderPath ?? null,
    authToken: null,
  })
}

export async function apiSearchTranscripts(query: string): Promise<{ results: SearchTranscriptResult[] }> {
  return invoke('api_search_transcripts', { query })
}

export async function apiExportRecording(
  recordingId: string,
  format: 'txt' | 'srt' | 'markdown',
  source?: 'realtime' | 'offline_asr' | null,
  outputDir?: string | null
): Promise<{ status: string; path: string }> {
  return invoke('api_export_recording', { recordingId, format, source: source ?? null, outputDir: outputDir ?? null })
}

export async function apiUpdateSegmentText(segmentId: string, text: string): Promise<void> {
  return invoke('api_update_segment_text', { segmentId, text })
}

/** 读会议文件夹的说话人命名表（{speakerId: 自定义名}）。 */
export async function getSpeakerNames(folderPath: string): Promise<Record<string, string>> {
  return invoke('api_get_speaker_names', { folderPath })
}

/** 读会议文件夹 metadata.json 里记录的离线识别模型。 */
export async function getRetranscribedModel(folderPath: string): Promise<string> {
  return invoke('api_get_retranscribed_model', { folderPath })
}

/** 读会议文件夹 metadata.json 里的离线识别摘要（模型 / 音频时长 / 识别耗时）。 */
export async function getOfflineRecognitionInfo(folderPath: string): Promise<{
  model?: string
  duration_seconds?: number
  elapsed_seconds?: number
  retranscribed_at?: string
  /** 上游告警（内容风控部分拦截 / 档位降级 / 部分分片失败） */
  warnings?: string[]
}> {
  return invoke('api_get_offline_recognition_info', { folderPath })
}

/** 保存某个说话人的自定义名（空名 = 恢复默认「说话人N」）。 */
export async function setSpeakerName(folderPath: string, speakerId: string, name: string): Promise<void> {
  return invoke('api_set_speaker_name', { folderPath, speakerId, name })
}

export async function openRecordingFolder(recordingId: string): Promise<void> {
  return invoke('open_recording_folder', { recordingId })
}

// ── 设置 ──────────────────────────────────────────────────────────────────────

export async function apiGetSettings(): Promise<Record<string, string>> {
  return invoke<Record<string, string>>('api_get_settings')
}

export async function apiSaveSetting(key: string, value: string | null): Promise<void> {
  return invoke('api_save_setting', { key, value })
}

export async function apiGetTranscriptConfig(): Promise<{ provider: string; model: string; api_key?: string | null } | null> {
  return invoke('api_get_transcript_config', { authToken: null })
}

export async function apiSaveTranscriptConfig(provider: string, model: string, apiKey: string | null): Promise<void> {
  return invoke('api_save_transcript_config', { provider, model, apiKey, authToken: null })
}

// ── 录音偏好 ──────────────────────────────────────────────────────────────────

export async function getRecordingPreferences(): Promise<RecordingPreferences> {
  return invoke<RecordingPreferences>('get_recording_preferences')
}

export async function setRecordingPreferences(preferences: {
  recordingsFolder: string
  autoSave: boolean
  defaultAsrModel?: string
}): Promise<void> {
  return invoke('set_recording_preferences', { preferences })
}

export async function getDefaultRecordingsFolderPath(): Promise<string> {
  return invoke<string>('get_default_recordings_folder_path')
}

export async function openRecordingsFolder(): Promise<void> {
  return invoke('open_recordings_folder')
}

export async function selectRecordingFolder(): Promise<string | null> {
  return invoke<string | null>('select_recording_folder')
}

/** 录音中热切换本地流式 ASR 引擎（X-ASR）。 */
export async function switchAsrModel(): Promise<void> {
  return invoke('switch_asr_model')
}

// ── 本地 TTS（sherpa-onnx） ──────────────────────────────────────────────────

export async function ttsListModels(): Promise<import('@/types').LocalTtsModelInfo[]> {
  return invoke('tts_list_models')
}

export async function ttsSynthesize(
  text: string,
  voice?: string,
  model?: string,
  language?: string,
): Promise<TtsSynthesisResult> {
  return invoke<TtsSynthesisResult>('tts_synthesize', {
    text,
    voice: voice ?? null,
    model: model ?? null,
    language: language ?? null,
  })
}

/** 弹出保存对话框，把 TTS 音频保存到用户选择的位置。返回写入路径（取消时 null）。 */
export async function saveTtsAudio(
  audioBase64: string,
  suggestedName: string,
  mime: string,
): Promise<string | null> {
  return invoke<string | null>('save_tts_audio', {
    audioBase64,
    suggestedName,
    mime,
  })
}

// ── 文件导入 ──────────────────────────────────────────────────────────────────

export async function selectAndValidateAudio(): Promise<AudioFileInfo | null> {
  return invoke<AudioFileInfo | null>('select_and_validate_audio_command')
}

export async function startImportAudio(
  sourcePath: string,
  title: string,
  language?: string,
  model?: string | null,
  provider?: string | null
): Promise<{ message: string }> {
  return invoke('start_import_audio_command', {
    sourcePath,
    title,
    language: language ?? null,
    model: model ?? null,
    provider: provider ?? null,
  })
}

export async function cancelImportAudio(): Promise<void> {
  return invoke('cancel_import_command')
}

export function onImportProgress(callback: (p: ImportProgress) => void): Promise<UnlistenFn> {
  return listen<ImportProgress>('import-progress', (e) => callback(e.payload))
}

export function onImportComplete(callback: (r: ImportResult) => void): Promise<UnlistenFn> {
  return listen<ImportResult>('import-complete', (e) => callback(e.payload))
}

export function onImportError(callback: (e: ImportError) => void): Promise<UnlistenFn> {
  return listen<ImportError>('import-error', (e) => callback(e.payload))
}

export function onImportWarning(callback: (w: ImportWarning) => void): Promise<UnlistenFn> {
  return listen<ImportWarning>('import-warning', (e) => callback(e.payload))
}

// ── 重新转写（离线转写已导入的音频） ─────────────────────────────────────────

export async function startRetranscription(
  meetingId: string,
  meetingFolderPath: string,
  model?: string | null,
  provider?: string | null,
  /** 识别语言（规范码）。'auto'/空 = 交给上游自动检测。 */
  language?: string | null
): Promise<{ meeting_id: string; message: string }> {
  return invoke('start_retranscription_command', {
    meetingId,
    meetingFolderPath,
    // 传 'auto' 而不是 null：null 会让后端回落到「上一次录音的全局语言偏好」，
    // 而这里用户明确选了自动检测（见 retranscription.rs 的语言语义注释）。
    language: language && language !== '' ? language : 'auto',
    model: model ?? null,
    provider: provider ?? null,
    estimatedRtf: null,
  })
}

export async function cancelRetranscription(): Promise<void> {
  return invoke('cancel_retranscription_command')
}

/** 翻译链路告警（如「模型返回空译文」）——后端 60s 节流后下发，前端 toast 提示。 */
export function onTranslationWarning(callback: (e: { message: string }) => void): Promise<UnlistenFn> {
  return listen<{ message: string }>('translation-warning', (e) => callback(e.payload))
}

export function onRetranscriptionProgress(callback: (p: RetranscriptionProgress) => void): Promise<UnlistenFn> {
  return listen<RetranscriptionProgress>('retranscription-progress', (e) => callback(e.payload))
}

export function onRetranscriptionComplete(callback: (r: RetranscriptionResult) => void): Promise<UnlistenFn> {
  return listen<RetranscriptionResult>('retranscription-complete', (e) => callback(e.payload))
}

export function onRetranscriptionError(callback: (e: RetranscriptionError) => void): Promise<UnlistenFn> {
  return listen<RetranscriptionError>('retranscription-error', (e) => callback(e.payload))
}

/** 用户主动「停止识别」成功中断（不是故障）：前端提示「已停止」并复位进行中状态 */
export function onRetranscriptionCancelled(callback: (e: { meeting_id: string }) => void): Promise<UnlistenFn> {
  return listen<{ meeting_id: string }>('retranscription-cancelled', (e) => callback(e.payload))
}

export function onRetranscriptionPartial(callback: (p: RetranscriptionPartial) => void): Promise<UnlistenFn> {
  return listen<RetranscriptionPartial>('retranscription-partial', (e) => callback(e.payload))
}

// ── 音频测试（模型验证） ──────────────────────────────────────────────────────

export async function startAudioTest(
  modelName: string,
  micDeviceName?: string | null,
  systemDeviceName?: string | null,
  remoteAsrModel?: string | null,
): Promise<number> {
  return invoke<number>('start_audio_test', {
    modelName,
    micDeviceName: micDeviceName ?? null,
    systemDeviceName: systemDeviceName ?? null,
    remoteAsrModel: remoteAsrModel ?? null,
  })
}

export async function stopAudioTest(): Promise<void> {
  return invoke('stop_audio_test')
}

/** 重新播放示例音频（自检进行中再次触发），返回 WAV 时长（秒）。 */
export async function replayAudioTest(): Promise<number> {
  return invoke<number>('replay_audio_test')
}

/** 自检转写事件（payload 与 TranscriptUpdate 一致，来自独立测试链路）。 */
export function onAudioTestTranscript(callback: (update: TranscriptUpdate) => void): Promise<UnlistenFn> {
  return listen<TranscriptUpdate>('audio-test-transcript', (event) => callback(event.payload))
}

/** 自检示例音频开始播放（带 duration，驱动前端进度条）。 */
export function onAudioTestPlaybackStarted(
  callback: (payload: { duration: number }) => void
): Promise<UnlistenFn> {
  return listen<{ duration: number }>('audio-test-playback-started', (event) => callback(event.payload))
}

/** 转写错误事件 payload（录音与音频自检共用同一转写链路，后端两处都会发）。 */
export interface TranscriptionErrorPayload {
  error: string
  userMessage?: string
  actionable?: boolean
}

/** 转写致命错误（如模型初始化失败 / 远程连接失败）。 */
export function onTranscriptionError(callback: (e: TranscriptionErrorPayload) => void): Promise<UnlistenFn> {
  return listen<TranscriptionErrorPayload>('transcription-error', (e) => callback(e.payload))
}

/** 转写非致命警告（payload 为纯文本消息，如远程流式会话内错误）。 */
export function onTranscriptionWarning(callback: (message: string) => void): Promise<UnlistenFn> {
  return listen<string>('transcription-warning', (e) => callback(e.payload))
}

/**
 * 识别链路状态（2026-09-29）：远程流式 ASR 连上时 running=true，终止时 running=false
 * + reason（'credits' 积分不足 | 'config' 鉴权/配置 | 'unavailable' 重连耗尽
 * | 'ended' 正常结束）。只用于把底部「● 实时转写中」换成「▲ 识别已停止」——
 * 录音与落盘完全不受影响。
 */
export interface TranscriptionStatusPayload {
  running: boolean
  reason?: string
}

export function onTranscriptionStatus(
  callback: (s: TranscriptionStatusPayload) => void
): Promise<UnlistenFn> {
  return listen<TranscriptionStatusPayload>('transcription-status', (e) => callback(e.payload))
}

// ── 语言偏好 ──────────────────────────────────────────────────────────────────

export async function setLanguagePreference(language: string): Promise<void> {
  return invoke('set_language_preference', { language })
}

// ── 录音事件 ──────────────────────────────────────────────────────────────────

export function onTranscriptUpdate(callback: (update: TranscriptUpdate) => void): Promise<UnlistenFn> {
  return listen<TranscriptUpdate>('transcript-update', (event) => callback(event.payload))
}

export function onRecordingStarted(callback: () => void): Promise<UnlistenFn> {
  return listen('recording-started', callback)
}

export function onRecordingStopped(
  callback: (payload: { message: string; folder_path?: string; meeting_name?: string }) => void
): Promise<UnlistenFn> {
  return listen<{ message: string; folder_path?: string; meeting_name?: string }>(
    'recording-stopped',
    (event) => callback(event.payload)
  )
}

export function onRecordingPaused(callback: () => void): Promise<UnlistenFn> {
  return listen('recording-paused', callback)
}

export function onRecordingResumed(callback: () => void): Promise<UnlistenFn> {
  return listen('recording-resumed', callback)
}

export function onSpeechDetected(callback: () => void): Promise<UnlistenFn> {
  return listen('speech-detected', callback)
}

/** VAD 检测到人声（active=true）/ 结束（active=false），用于「正在识别」提示 */
export function onVadSpeechActivity(callback: (payload: { active: boolean }) => void): Promise<UnlistenFn> {
  return listen<{ active: boolean }>('vad-speech-activity', (event) => callback(event.payload))
}

export function onMicMuteChanged(callback: (payload: { muted: boolean }) => void): Promise<UnlistenFn> {
  return listen<{ muted: boolean }>('mic-mute-changed', (event) => callback(event.payload))
}

export function onDefaultDeviceChanged(
  callback: (payload: { microphone?: string | null; system_audio?: string | null }) => void
): Promise<UnlistenFn> {
  return listen<{ microphone?: string | null; system_audio?: string | null }>(
    'default-device-changed',
    (event) => callback(event.payload)
  )
}

export function onWaitingForAudioDevice(
  callback: (payload: { microphone?: string | null; system_audio?: string | null }) => void
): Promise<UnlistenFn> {
  return listen<{ microphone?: string | null; system_audio?: string | null }>(
    'waiting-for-audio-device',
    (event) => callback(event.payload)
  )
}

// ── 翻译 ──────────────────────────────────────────────────────────────────────

export async function translateText(
  text: string,
  direction: TranslationDirection,
  target?: TranslateTargetLang,
  requestId?: string
): Promise<string> {
  return invoke<string>('translate_text', {
    text,
    direction,
    target: target ?? null,
    requestId: requestId ?? null,
  })
}

export async function setTranslationEnabled(enabled: boolean): Promise<void> {
  return invoke('set_translation_enabled', { enabled })
}

export async function getTranslationEnabled(): Promise<boolean> {
  return invoke<boolean>('get_translation_enabled')
}

export async function setTranslationTargetLang(lang: TranslateTargetLang): Promise<void> {
  return invoke('set_translation_target_lang', { lang })
}

export async function getTranslationTargetLang(): Promise<TranslateTargetLang> {
  return invoke<TranslateTargetLang>('get_translation_target_lang')
}

/** 流式分段停顿（秒）：连续静音超过该时长后转写另起一段（仅流式引擎） */
export async function getFlowPauseSecs(): Promise<number> {
  return invoke<number>('get_flow_pause_secs')
}

export async function setFlowPauseSecs(secs: number): Promise<void> {
  return invoke('set_flow_pause_secs', { secs })
}

export async function setTranslationHomeLang(lang: string): Promise<void> {
  return invoke('set_translation_home_lang', { lang })
}

export async function getTranslationHomeLang(): Promise<string> {
  return invoke<string>('get_translation_home_lang')
}

export async function setTranslationEngine(engine: TranslationEngine): Promise<void> {
  return invoke('set_translation_engine', { engine })
}

export async function getTranslationEngine(): Promise<TranslationEngine> {
  return invoke<TranslationEngine>('get_translation_engine')
}

export function onTranslateUpdate(callback: (update: TranslateUpdate) => void): Promise<UnlistenFn> {
  return listen<TranslateUpdate>('translate-update', (event) => callback(event.payload))
}

/** translate_text 带 requestId 时的流式增量事件（hymt2 引擎；opus 不发） */
export function onTranslateTextStream(
  callback: (e: TranslateTextStreamEvent) => void
): Promise<UnlistenFn> {
  return listen<TranslateTextStreamEvent>('translate-text-stream', (event) => callback(event.payload))
}

// ── 其他 ──────────────────────────────────────────────────────────────────────

export async function getTranscriptHistory(): Promise<TranscriptSegment[]> {
  return invoke<TranscriptSegment[]>('get_transcript_history')
}

export async function openExternalUrl(url: string): Promise<void> {
  return invoke('open_external_url', { url })
}

export function onFirstLaunchDetected(callback: () => void): Promise<UnlistenFn> {
  return listen('first-launch-detected', callback)
}

export function onDatabaseInitialized(callback: () => void): Promise<UnlistenFn> {
  return listen('database-initialized', callback)
}

// ── 音频电平 / 频谱监听 ──────────────────────────────────────────────────────

export async function startAudioLevelMonitoring(deviceNames: string[]): Promise<void> {
  return invoke('start_audio_level_monitoring', { deviceNames })
}

export async function stopAudioLevelMonitoring(): Promise<void> {
  return invoke('stop_audio_level_monitoring')
}

export function onAudioLevels(callback: (update: AudioLevelUpdate) => void): Promise<UnlistenFn> {
  return listen<AudioLevelUpdate>('audio-levels', (event) => callback(event.payload))
}

// ── 会议总结（本地 GGUF） ─────────────────────────────────────────────────────

/** 已注册的本地总结模型列表（按后端优先级排序）。 */
export async function summaryLocalModels(): Promise<SummaryLocalModelInfo[]> {
  return invoke<SummaryLocalModelInfo[]>('summary_local_models')
}

/** 通过本地模型生成总结；modelId 省略时后端自动选第一个已安装的总结模型。 */
export async function summaryLocalGenerate(
  requestId: string,
  prompt: string,
  options?: { maxTokens?: number; modelId?: string }
): Promise<void> {
  return invoke('summary_local_generate', {
    requestId,
    prompt,
    maxTokens: options?.maxTokens ?? null,
    modelId: options?.modelId ?? null,
  })
}

export async function summaryCancel(requestId: string): Promise<void> {
  return invoke('summary_cancel', { requestId })
}

export async function summarySave(
  recordingId: string,
  source: 'realtime' | 'offline',
  content: string
): Promise<string> {
  return invoke<string>('summary_save', { recordingId, source, content })
}

export async function summaryLoad(
  recordingId: string,
  source: 'realtime' | 'offline'
): Promise<string | null> {
  return invoke<string | null>('summary_load', { recordingId, source })
}

export function onSummaryStream(callback: (e: SummaryStreamEvent) => void): Promise<UnlistenFn> {
  return listen<SummaryStreamEvent>('summary-stream', (e) => callback(e.payload))
}

/** 把总结内容导出为 Markdown 文件，返回导出文件路径。 */
export async function summaryExportMarkdown(
  recordingId: string,
  content: string,
  outputDir?: string | null
): Promise<string> {
  return invoke<string>('summary_export_markdown', {
    recordingId,
    content,
    outputDir: outputDir ?? null,
  })
}

// ── 桌面字幕悬浮窗 ─────────────────────────────────────────────────────────────

export async function showSubtitleWindow(): Promise<void> {
  return invoke('show_subtitle_window')
}

export async function hideSubtitleWindow(): Promise<void> {
  return invoke('hide_subtitle_window')
}

export async function toggleSubtitleWindow(): Promise<boolean> {
  return invoke<boolean>('toggle_subtitle_window')
}

export async function getSubtitleWindowState(): Promise<boolean> {
  return invoke<boolean>('get_subtitle_window_state')
}

export function onSubtitleWindowState(
  callback: (payload: { visible: boolean }) => void
): Promise<UnlistenFn> {
  return listen<{ visible: boolean }>('subtitle-window-state', (event) => callback(event.payload))
}

export interface SubtitleSegmentInput {
  sequence_id: number
  text: string
  is_partial: boolean
}

export interface SubtitleTranslationInput {
  sequence_id: number
  translated_text: string
}

export async function pushSubtitleSegment(update: SubtitleSegmentInput): Promise<void> {
  return invoke('push_subtitle_segment', { update })
}

export async function pushSubtitleTranslation(update: SubtitleTranslationInput): Promise<void> {
  return invoke('push_subtitle_translation', { update })
}

// ── 悬浮球 ───────────────────────────────────────────────────────────────────

export async function showFloatingBall(): Promise<void> {
  return invoke('show_floating_ball')
}

export async function hideFloatingBall(): Promise<void> {
  return invoke('hide_floating_ball')
}

export async function toggleFloatingBall(): Promise<boolean> {
  return invoke<boolean>('toggle_floating_ball')
}

export async function getFloatingBallState(): Promise<boolean> {
  return invoke<boolean>('get_floating_ball_state')
}

export function onFloatingBallState(
  callback: (payload: { visible: boolean }) => void
): Promise<UnlistenFn> {
  return listen<{ visible: boolean }>('floating-ball-state', (event) => callback(event.payload))
}

/** 收集客户端诊断日志（脱敏后的日志尾部）。 */
export async function collectDiagLog(): Promise<string> {
  return invoke('collect_diag_log')
}

/** 诊断日志附加范围（2026-09-28）：按文件数（最近 N 次运行）或按时间窗（最近一天）。 */
export interface DiagLogRange {
  /** 最近 N 个日志文件（≈ 最近 N 次运行），每文件 ≤320KB */
  maxFiles?: number
  /** 最近 N 小时内修改过的日志文件（优先于 maxFiles），每文件 ≤160KB */
  sinceHours?: number
}

/** 按用户选择的范围收集诊断日志；range 省略时等同 collectDiagLog（默认最近 2 个文件）。 */
export async function collectDiagLogRange(range?: DiagLogRange): Promise<string> {
  return invoke('collect_diag_log', {
    maxFiles: range?.maxFiles ?? null,
    sinceHours: range?.sinceHours ?? null,
  })
}

/** 应用日志目录绝对路径：「附加日志文件…」对话框的默认定位（macOS/Windows 通用，dev 模式指向 target 旁 logs/）。 */
export async function getLogDir(): Promise<string | null> {
  return invoke('get_log_dir')
}

/** 直接用系统文件管理器打开应用日志目录；返回打开后的绝对路径。
 *  反馈卡「打开日志文件夹」按钮用 —— 免得用户自己去找 %LOCALAPPDATA%\VoxMinutes\logs。 */
export async function openLogFolder(): Promise<string> {
  return invoke<string>('open_log_folder')
}

/** 构建/安装信息：版本号 + 可执行文件落地时间（用于分辨「装的是哪一版」）。 */
export async function getBuildInfo(): Promise<{ version: string; exeModifiedUnix: number | null }> {
  return invoke('get_build_info')
}

/** 读取用户手动挑选的日志文件（同样脱敏 + 单文件 ≤160KB），头部标注「用户手动附加」。 */
export async function collectManualLogs(paths: string[]): Promise<string> {
  return invoke('collect_manual_logs', { paths })
}
