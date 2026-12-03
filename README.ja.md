<div align="center">

<img src="docs/assets/readme/icon.png" alt="VoxMinutes" width="96" />

# VoxMinutes

**完全ローカルの会議アシスタント · 永久無料オープンソース · システム音声とマイクを同時録音 · リアルタイム文字起こし・13言語翻訳・デスクトップ字幕・ローカル音声合成・AI議事録。データは端末の外に出ません**

**[English](README.en.md) | [中文](README.md) | [한국어](README.ko.md) | 日本語**

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)
[![Mode](https://img.shields.io/badge/mode-100%25%20local-green)]()
[![Price](https://img.shields.io/badge/price-free%20forever-brightgreen)]()

</div>

---

## 主な機能

VoxMinutes は Tauri 2 製の**100% ローカル動作**デスクトップ会議アシスタントです。アカウント登録、クレジット課金、クラウドゲートウェイ、外部 LLM API 送信は一切なく、すべての処理をお使いの PC 上で完結できます。

- **2系統の同時録音**: システム音声とマイクを同時に録音・ミックス。
- **ローカル文字起こし**: `X-ASR`（中英ストリーミング）と `SenseVoice`（日/中/英/韓/広東語）に対応。
- **ローカル翻訳 & デスクトップ字幕**: `OPUS-MT` と `Hy-MT2-1.8B`（13言語対応）および最前面字幕ウィンドウ。
- **ローカル音声合成 (TTS)**: `sherpa-onnx` による `Matcha` / `Piper` / `Supertonic 3` ローカル合成と既定音声管理。
- **ローカル AI 議事録**: `llama-helper`（llama.cpp サイドカー）+ ローカル GGUF モデルでオフライン要約。
- **ローカル履歴管理**: SQLite 全文検索、セグメント編集、話者ラベル、再文字起こし、結合、TXT/SRT/Markdown/PDF エクスポート。

## プライバシーとオフライン動作

- 録音・文字起こし・翻訳・音声合成・要約はすべてローカルで処理され、テレメトリやクラウド推論送信は行われません。
- ネットワーク通信は、ユーザーが**明示的にモデルをダウンロードする場合**または**設定 → アプリ情報で手動アップデート確認を行う場合**にのみ発生します。

## ソースからビルド

開発手順は [docs/DEV_COMMANDS.md](docs/DEV_COMMANDS.md) および [README.en.md](README.en.md) を参照してください。ライセンスは [AGPL-3.0](LICENSE) です。
