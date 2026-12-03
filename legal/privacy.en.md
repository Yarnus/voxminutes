# VoxMinutes Privacy Policy

**Effective date: 2026-12-03**
**Operator: VoxMinutes Developer**
**Contact: voxmin@qq.com**

---

## 1. Introduction

VoxMinutes ("the App") is a **local-only** meeting-notes desktop tool that runs directly on your own computer to record microphone and system audio, transcribe speech, translate text, synthesize speech (TTS), and generate meeting summaries.

**The App requires no account, has no billing or credit system, and sends none of your audio or transcripts to cloud AI servers.**

By using the App you confirm that you have read and understood this policy.

---

## 2. Data stored strictly on your computer

All user and workspace data stay locally on your device:

| Data | Where it is stored |
|---|---|
| Audio recordings | The folder you choose in Settings (default: `~/recordings`) |
| Transcripts, translations, summaries | Same meeting folder (`transcripts.json`, `metadata.json`, Markdown files) |
| Local database (meetings, segments, settings) | App data directory (macOS: `~/Library/Application Support/com.voxminutes.app`; Windows: `%LOCALAPPDATA%\com.voxminutes.app`) |
| Logs | `logs/` in the writable app or local data directory |
| Local AI models (ASR / translation / TTS / summary) | Your models directory (customizable in Settings) |

> **Uninstalling the App does not automatically delete the data above.** Remove your recordings folder and app data directory manually if you wish to erase them.

---

## 3. Network activity (only when you explicitly initiate it)

The App makes **no background telemetry, analytics, or startup announcement requests**. Network connections only occur when you explicitly trigger:

1. **Downloading local AI models**: connects to public model hosts/mirrors (GitHub Releases, HuggingFace, hf-mirror, ModelScope) to fetch the selected model files. Standard HTTP access metadata (such as IP address) is subject to those external hosts.
2. **Manually checking for software updates**: connects to `voxmin.top` when you click "Check for updates" in Settings -> About.

---

## 4. What we do NOT collect

- Name, phone number, email address or government ID
- Device hardware identifiers or remote account tokens
- Audio recordings, transcripts, translations or summaries
- Precise location, contacts, call logs, SMS or clipboard contents
- Unrelated files on your computer
- In-app analytics or crash telemetry (the App contains **no third-party analytics SDK**)

---

## 5. Your control

Because all recordings, databases, models and exports reside on your local drive, you can inspect, export, back up or permanently delete them at any time. Once your models are installed, the App operates completely offline.

---

## 6. Children

The App is designed for adults. Users **under 14** should use the App only with consent and supervision of a parent or guardian.

---

## 7. Changes and contact

We may update this policy as the App evolves and revise the effective date above.

Questions or requests: `voxmin@qq.com` · VoxMinutes Developer
