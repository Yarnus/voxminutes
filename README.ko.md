<div align="center">

<img src="docs/assets/readme/icon.png" alt="VoxMinutes" width="96" />

# VoxMinutes

**로컬 전용 회의 어시스턴트 · 영구 무료 오픈소스 · 시스템 오디오와 마이크 동시 녹음 · 실시간 받아쓰기, 13개 언어 번역, 데스크톱 자막, 로컬 음성 합성 및 AI 회의록 — 모든 데이터가 기기 밖으로 나가지 않습니다**

**[English](README.en.md) | [中文](README.md) | 한국어 | [日本語](README.ja.md)**

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)
[![Mode](https://img.shields.io/badge/mode-100%25%20local-green)]()
[![Price](https://img.shields.io/badge/price-free%20forever-brightgreen)]()

</div>

---

## 주요 기능

VoxMinutes는 Tauri 2 기반의 **100% 로컬 전용** 데스크톱 회의 어시스턴트입니다. 계정 등록, 크레딧 과금, 클라우드 게이트웨이 또는 외부 LLM API 없이 모든 처리가 내 기기에서 실행됩니다.

- **2채널 동시 녹음**: 시스템 사운드와 마이크를 함께 녹음하고 믹싱합니다.
- **로컬 실시간 받아쓰기**: `X-ASR`(중·영 스트리밍) 및 `SenseVoice`(한/중/영/일/광둥어) 지원.
- **로컬 번역**: `OPUS-MT`(중↔영 고속 번역) 및 `Hy-MT2-1.8B`(13개 언어 지원) + 데스크톱 자막 창.
- **로컬 음성 합성(TTS)**: `sherpa-onnx` 기반 `Matcha`, `Piper`, `Supertonic 3` 모델 지원 및 언어별 기본 음색 설정.
- **로컬 AI 회의록**: `llama-helper`(`llama.cpp` 사이드카)와 GGUF 모델로 오프라인 요약 생성.
- **로컬 기록 관리**: SQLite 전문 검색, 세그먼트 편집, 화자 이름 지정, 재인식, 병합 및 TXT/SRT/Markdown/PDF 내보내기.

## 개인정보 보호 및 오프라인 실행

- 녹음, 음성 인식, 번역, 음성 합성 및 요약은 모두 기기 내부에서만 실행됩니다.
- 네트워크 연결은 사용자가 **직접 모델을 다운로드**하거나 **설정 → 정보에서 수동으로 업데이트를 확인할 때**만 발생합니다.

## 소스에서 빌드

자세한 개발 및 빌드 명령은 [docs/DEV_COMMANDS.md](docs/DEV_COMMANDS.md) 및 [README.en.md](README.en.md)를 참고하세요. 라이선스는 [AGPL-3.0](LICENSE)을 따릅니다.
