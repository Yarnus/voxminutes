<div align="center">

<img src="docs/assets/readme/icon.png" alt="VoxMinutes" width="96" />

# VoxMinutes

**您的纯本地会议助手 · 永久免费开源 · 系统声音与麦克风同步录制 · 实时转写、13 种语言翻译、桌面悬浮字幕、本地语音朗读与 AI 会议纪要，音频与文本全程不出设备**

<sub>Your local-only meeting assistant · Free & open source forever · Records system audio & mic together · Live transcription, translation into 13 languages, floating desktop subtitles, local TTS & AI meeting notes — your data stays on your device</sub>

<sub>로컬 전용 회의 어시스턴트 · 영구 무료 오픈소스 · 시스템 오디오와 마이크 동시 녹음 · 실시간 받아쓰기, 13개 언어 번역, 데스크톱 자막, 로컬 TTS, AI 회의록 — 모든 데이터가 기기 밖으로 나가지 않습니다</sub>

<sub>完全ローカルの会議アシスタント · 永久無料オープンソース · システム音声とマイクを同時録音 · リアルタイム文字起こし・13言語翻訳・デスクトップ字幕・ローカル音声合成・AI議事録。データは端末の外に出ません</sub>

**官网（下载 / 文档 / 常见问题）：[voxmin.top](https://voxmin.top)**

**[English](README.en.md) | 中文 | [한국어](README.ko.md) | [日本語](README.ja.md)**

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20%C2%B7%20macOS%20soon-lightgrey)]()
[![Mode](https://img.shields.io/badge/mode-100%25%20local-green)]()
[![Price](https://img.shields.io/badge/price-free%20forever-brightgreen)]()
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](https://github.com/Longt-audio/voxminutes/pulls)

🎙️ **双路录音** · 📝 **实时转写** · 🌐 **13 种语言翻译** · 💬 **桌面悬浮字幕** · 🤖 **本地 AI 会议纪要**

</div>

---

## 快速导航

[这是什么](#这是什么) · [为什么选择 VoxMinutes](#为什么选择-voxminutes) · [下载与安装](#下载与安装) · [功能特性](#功能特性) · [本地模型支持](#本地模型支持) · [从源码构建](#从源码构建) · [隐私与离线运行](#隐私与离线运行) · [参与贡献](#参与贡献)

---

## 这是什么

VoxMinutes 是一款**纯本地运行**的桌面会议助手（Tauri 2）：一边开会一边实时转写，同时把系统播放的声音和麦克风输入**两路音频同时录下**。

转写结果可在本地实时翻译成 13 种语言、以桌面悬浮字幕显示、使用本地语音合成朗读，并用本地 GGUF 大模型一键生成 AI 会议纪要——**无账号体系、无付费与积分、无云端或第三方 API 上传，所有处理全部在你的设备本地完成。**

首次启动时，内置的新手指引会带你选择模型目录并下载或导入所需模型（支持 GitHub、HuggingFace 镜像、ModelScope 多源下载，也支持本地压缩包 / GGUF 文件 / 文件夹导入）。

| | |
|---|---|
| **13 种** 本地翻译语言 | **2 路** 系统声音 + 麦克风同时录制 |
| **100%** 免费开源（AGPL-3.0） | **0 字节** 音频与文本上传 |

## 为什么选择 VoxMinutes

| 痛点 | 常见工具 | VoxMinutes |
|------|----------|------------|
| 费用 | 按分钟或订阅收费 | **永久免费开源**，无时长、次数或账号限制 |
| 隐私 | 音频上传云端处理 | **全部推理在本机完成**，音频与文本不出设备 |
| 录音 | 只录麦克风或只录系统声音 | **系统声音 + 麦克风同时录制**、自动混音 |
| 转写 | 依赖云端接口，断网不可用 | **本地双引擎（X-ASR 流式 / SenseVoice 离线）**，模型装好即可完全离线 |
| 翻译 | 需另开第三方翻译工具 | **本地 OPUS-MT 与 Hy-MT2 双引擎**，13 种语言句级实时翻译 + 桌面悬浮字幕 |
| 朗读 | 需要联网 TTS 接口 | **本地 sherpa-onnx TTS**（Matcha / Piper / Supertonic），支持按语种配置默认音色 |
| 纪要 | 需把转写文本发给在线 LLM | **本地 llama.cpp sidecar（Qwen / Gemma GGUF）** 离线流式生成 |

## 下载与安装

| 平台 | 状态 | 下载 |
|---|---|---|
| 🪟 **Windows 10 / 11** | ✅ **正式支持** | [voxmin.top/#download](https://voxmin.top/#download) / [GitHub Releases](https://github.com/Longt-audio/voxminutes-releases/releases/latest) |
| 🍎 **macOS（Apple 芯片）** | 🔜 **支持源码开发** | 可从源码运行开发版；发布包计划中 |
| 🐧 **Linux** | 📋 **计划中** | 欢迎到 [Issues](https://github.com/Longt-audio/voxminutes/issues) 反馈需求 |

**首次使用：**

1. 启动后**新手指引**会带你确认隐私与使用条款、选择界面语言并设置模型目录
2. 下载或从本地导入语音识别模型（必选），按需安装翻译、总结或 TTS 模型
3. 选择麦克风与系统音频设备即可开始双路录制与实时转写

## 功能特性

- **双路录音**：系统声音与麦克风同时采集、自动混音
- **本地实时转写**：
  - `X-ASR`（中英双语纯流式，480ms chunk，支持录音中模型识别）
  - `SenseVoice`（中/英/日/韩/粤多语言，VAD 分段转写与离线识别）
- **本地实时与文本翻译**：
  - `OPUS-MT`（轻量快速，中英互译）
  - `Hy-MT2-1.8B`（高质量，支持中/英/日/韩/法/德/西/俄/葡/繁中/粤/泰/越 13 种目标语言）
- **桌面悬浮字幕**：独立置顶字幕窗，可拖动、调整行数与字号
- **本地语音合成（TTS）**：基于 `sherpa-onnx` 的本地 `Matcha`、`Piper` 与 `Supertonic 3` 模型，支持按语种配置默认音色与导出 WAV
- **本地 AI 会议纪要**：通过 `llama-helper`（llama.cpp sidecar）运行本地 GGUF 大模型生成主题、结论与待办
- **历史与检索**：本地 SQLite 存储，支持全文搜索、行内编辑、说话人标注、重新识别、多段合并与 TXT / SRT / Markdown / PDF 导出

## 本地模型支持

所有本地模型均不在安装包中捆绑，可在应用内按需下载或导入：

| 模型 | 用途 | 大小 | 下载源 |
|------|------|------|--------|
| SenseVoice（sherpa-onnx） | ASR：中/英/日/韩/粤 | ~854 MB | GitHub Releases / gh-proxy |
| X-ASR 480ms（sherpa-onnx） | ASR：中英纯流式 | ~557 MB | GitHub Releases / gh-proxy |
| OPUS-MT 中→英 / 英→中 | 翻译（快速） | 各 ~113 MB | HuggingFace / hf-mirror / ModelScope |
| Hy-MT2-1.8B（GGUF） | 翻译（高质量，13 种语言） | ~1.1 GB | HuggingFace / hf-mirror |
| Qwen2.5-3B-Instruct | 会议总结 | ~2.1 GB | HuggingFace / hf-mirror / ModelScope |
| Qwen3-4B-Instruct-2507 | 会议总结 | ~2.5 GB | HuggingFace / hf-mirror |
| Gemma-3-4B-it | 会议总结 | ~2.5 GB | HuggingFace / hf-mirror |
| Matcha / Piper / Supertonic | 本地 TTS（见 `scripts/download-tts-models.*`） | 按模型 | GitHub Releases / hf-mirror |

## 从源码构建

环境：Node.js 22+、pnpm 11+、Rust、CMake、libclang、FFmpeg。

```bash
cd frontend
pnpm install --ignore-workspace
pnpm build
pnpm tauri:dev
```

更多开发命令与 sidecar 构建说明见 [docs/DEV_COMMANDS.md](docs/DEV_COMMANDS.md)。

## 隐私与离线运行

- 所有录音采集、语音识别、翻译、语音合成与会议总结**全部在本机完成**，无任何云端网关或账号体系，不集成第三方统计或遥测 SDK。
- 软件仅在你**主动点击下载模型**或**在设置中手动检查软件更新**时发起网络请求；模型就绪后可完全断网使用。
- 详见 [legal/隐私政策.zh.md](legal/隐私政策.zh.md) 与 [legal/用户协议.zh.md](legal/用户协议.zh.md)。

## 参与贡献

欢迎提交 Issue 与 Pull Request，提交前请确认前端类型检查/构建及 Rust workspace 检查通过。

- 开源协议：**AGPL-3.0**（见 [LICENSE](LICENSE)）
