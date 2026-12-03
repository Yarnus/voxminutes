<div align="center">

<img src="docs/assets/readme/icon.png" alt="VoxMinutes" width="96" />

# VoxMinutes

**Your local-only meeting assistant · Free & open source forever · Records system audio & mic together · Live transcription, translation into 13 languages, floating desktop subtitles, local TTS & AI meeting notes — your data never leaves your device**

<sub>您的纯本地会议助手 · 永久免费开源 · 系统声音与麦克风同步录制 · 实时转写、13 种语言翻译、桌面悬浮字幕、本地语音朗读与 AI 会议纪要，音频与文本全程不出设备</sub>

**Website: [voxmin.top](https://voxmin.top/en/)**

**English | [中文](README.md) | [한국어](README.ko.md) | [日本語](README.ja.md)**

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)
[![Mode](https://img.shields.io/badge/mode-100%25%20local-green)]()
[![Price](https://img.shields.io/badge/price-free%20forever-brightgreen)]()
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](https://github.com/Longt-audio/voxminutes/pulls)

🎙️ **Dual-channel recording** · 📝 **Live transcription** · 🌐 **13 languages** · 💬 **Desktop subtitles** · 🤖 **Local AI meeting notes**

</div>

---

## Quick links

[What it is](#what-it-is) · [Why VoxMinutes](#why-voxminutes) · [Features](#features) · [Local models](#local-models) · [Build from source](#build-from-source) · [Privacy](#privacy) · [License](#license)

---

## What it is

VoxMinutes is a **local-only** desktop meeting assistant built with Tauri 2 and React. It captures both **system audio and your microphone simultaneously** while transcribing locally in real time.

Transcripts can be translated locally into 13 languages, displayed in a floating desktop subtitle window, read aloud with local TTS models, and summarized using local GGUF LLMs — **with no user accounts, no credits, no cloud gateways, and no external API uploads.**

## Why VoxMinutes

| Pain point | Typical tools | VoxMinutes |
|---|---|---|
| Cost | Per-minute or monthly subscriptions | **Free & open source forever**, no usage caps |
| Privacy | Audio sent to cloud servers | **100% on-device inference**, 0 bytes uploaded |
| Recording | Mic only or system audio only | **Simultaneous system + microphone capture** |
| Transcription | Unusable offline | **On-device X-ASR streaming & SenseVoice**, fully offline |
| Translation | External translator needed | **Local OPUS-MT & Hy-MT2 engines**, 13 target languages |
| Summaries | Sends transcripts to cloud LLMs | **Local `llama-helper` (llama.cpp sidecar)** with GGUF models |

## Features

- **Dual-channel audio capture**: records microphone and system playback together
- **Local speech recognition**: `X-ASR` (streaming EN/ZH, 480ms chunks) and `SenseVoice` (multilingual ZH/EN/JA/KO/YUE)
- **Local translation**: `OPUS-MT` (fast EN↔ZH) and `Hy-MT2-1.8B` (13 target languages)
- **Floating desktop subtitles**: always-on-top resizable overlay
- **Local TTS**: `sherpa-onnx` offline synthesis (`Matcha`, `Piper`, `Supertonic 3`) with per-language voice defaults and WAV export
- **Local AI summaries**: `llama.cpp` sidecar running local GGUF models (`Qwen2.5-3B`, `Qwen3-4B-2507`, `Gemma-3-4B-it`)
- **Local SQLite history**: full-text search, inline segment editing, speaker labels, re-transcription, merge, and TXT/SRT/Markdown/PDF export

## Local models

Models are not bundled inside the installer. You can download or import them inside the app (GitHub Releases / HuggingFace / hf-mirror / ModelScope):

- **ASR**: `sense-voice`, `x-asr-480ms`
- **Translation**: `opus-mt-zh-en`, `opus-mt-en-zh`, `hy-mt2-1.8b-q4_k_m`
- **Summary**: `qwen2.5-3b-instruct-q4_k_m`, `qwen3-4b-instruct-2507-q4_k_m`, `gemma-3-4b-it-q4_k_m`
- **TTS**: `matcha-icefall-zh-baker`, `vits-piper-zh_CN-chaowen-medium`, `supertonic` (see `scripts/download-tts-models.sh` / `.ps1`)

## Build from source

Requirements: Node.js 22+, pnpm 11+, Rust, CMake, libclang, FFmpeg.

```bash
cd frontend
pnpm install --ignore-workspace
pnpm build
pnpm tauri:dev
```

See [docs/DEV_COMMANDS.md](docs/DEV_COMMANDS.md) for sidecar and workspace build instructions.

## Privacy

- All audio recording, speech recognition, translation, speech synthesis, and summarization run **exclusively on your computer** with zero telemetry or cloud inference.
- Network requests occur **only when you explicitly initiate** a model download or manually click "Check for updates" in Settings -> About.
- See [legal/privacy.en.md](legal/privacy.en.md) and [legal/terms.en.md](legal/terms.en.md).

## License

Published under **AGPL-3.0** — see [LICENSE](LICENSE).
