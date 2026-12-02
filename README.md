<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/cadence-logo-full-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="media/cadence-logo-full-light.png">
    <img alt="Cadence" src="media/cadence-logo-full-light.png" width="460">
  </picture>
</p>

<p align="center">
  <strong>Local-first AI voice dictation & text transformation for macOS, Windows, Linux, and Android.</strong>
</p>

<p align="center">
  <em>Hold down your hotkey, speak naturally, and clean, punctuated text pastes wherever your cursor is — 4X faster than typing, with 100% private on-device Whisper &amp; MLX or bring-your-own cloud AI.</em>
</p>

<p align="center">
  <a href="https://voicecadence.vercel.app"><img src="https://img.shields.io/badge/Website-voicecadence.vercel.app-EA580C?style=for-the-badge" alt="Website" /></a>
  <a href="https://github.com/rishabh777dev/cadence/releases/latest"><img src="https://img.shields.io/github/v/release/rishabh777dev/cadence?label=Version&style=for-the-badge&color=2563EB" alt="Version" /></a>
  <a href="https://github.com/rishabh777dev/cadence/releases/latest"><img src="https://img.shields.io/badge/Download-Latest-10B981.svg?style=for-the-badge" alt="Download" /></a>
  <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Android-475569?style=for-the-badge" alt="Platform" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6366F1.svg?style=for-the-badge" alt="License" /></a>
</p>

<p align="center">
  <a href="https://voicecadence.vercel.app"><strong>Website &amp; Downloads</strong></a> •
  <a href="https://github.com/rishabh777dev/cadence/releases/latest"><strong>All Release Binaries</strong></a> •
  <a href="#-features"><strong>Features</strong></a> •
  <a href="#-download--installation"><strong>Install</strong></a> •
  <a href="#%EF%B8%8F-quick-start-for-developers"><strong>Developer Setup</strong></a>
</p>

---

**Cadence** is a lightning-fast voice dictation and text-refinement platform across desktop and mobile. Hold down a hotkey, speak naturally, and clean, punctuated text instantly pastes wherever your cursor is. 

Speak 4X faster than you type — with complete privacy, local-first processing, instant voice shortcut expansion, and seamless multi-model intelligence.

<p align="center">
  <img src="media/home-page-demo.png" alt="Cadence Dashboard" width="850" />
</p>

---

## ✨ Features

- 🎙️ **Voice Dictation** — Hold your hotkey, speak, and release. Fast audio processing transcribes and pastes into any application in milliseconds.
- ⚡ **Zero-Latency Voice Shortcuts** — Bind custom spoken triggers to instant URLs, templates, or snippets that expand immediately without waiting on an LLM round-trip.
- ✨ **Magic Edit** — Highlight any text anywhere, hold your hotkey, give spoken instructions (e.g. *"make this bullet points"* or *"translate to Spanish"*), and watch it rewrite in-place.
- 🔒 **Local-First & Private** — Run embedded Whisper (`whisper.cpp`) or Apple MLX local models directly on your hardware. Your voice and transcripts never leave your machine.
- 🪶 **Lightweight Background Footprint** — Lazy server/engine imports and idle resource optimization keep background RAM minimal while staying ready at the hotkey.
- 🤖 **Bring Your Own Cloud Model** — Connect your preferred cloud API keys when desired: OpenAI, Groq, Anthropic, Google Gemini, Deepgram, and ElevenLabs.
- 🧹 **Intelligent Post-Processing** — Automatically strips verbal filler (*"um"*, *"ah"*, *"like"*) and applies context-aware grammar, casing, and punctuation cleanup.
- 📖 **Custom Dictionary & Tone Tuning** — Define custom word replacements (e.g. `"type script"` → `TypeScript`) and set app-specific tones (e.g. Code style for VS Code, Casual for Slack).
- 📱 **Android Companion** — Native Android APK build for mobile dictation and Whisper transcription on the go.
- 🧩 **Extensible Plugin Ecosystem** — Customize your pipeline with first-party and community plugins via the Cadence Voice Plugin SDK.

---

## ⌨️ Default Shortcuts

| Action | Shortcut | Description |
|---|---|---|
| **Voice Dictation** | `Control + Space` | Hold to speak, release to paste transcription |
| **Magic Edit** | `Alt + X` | Select text, hold and speak instructions to edit |
| **Cancel Dictation** | `Escape` | Cancel the current listening / transcription session |

*All shortcuts can be customized in the **Settings** tab.*

---

## 📥 Download & Installation

Get the latest installers from [**voicecadence.vercel.app**](https://voicecadence.vercel.app) or directly from [**GitHub Releases**](https://github.com/rishabh777dev/cadence/releases/latest):

| Platform | Architecture | Package |
|---|---|---|
| **Windows** | x64 | [`.exe Installer`](https://voicecadence.vercel.app/api/download?platform=windows) |
| **macOS** | Apple Silicon (M-series) | [`.dmg`](https://voicecadence.vercel.app/api/download?platform=mac&format=dmg) / [`.zip (arm64)`](https://voicecadence.vercel.app/api/download?platform=mac&format=zip) |
| **Linux** | x64 | [`.AppImage`](https://voicecadence.vercel.app/api/download?platform=linux&format=appimage) / [`.deb`](https://voicecadence.vercel.app/api/download?platform=linux&format=deb) |
| **Android** | Universal | [`.apk`](https://voicecadence.vercel.app/api/download?platform=android) |

---

## 🛠️ Quick Start for Developers

```bash
# 1. Clone the repository
git clone https://github.com/rishabh777dev/cadence.git
cd cadence

# 2. Install dependencies
pnpm install

# 3. Start development mode with hot-reload
pnpm dev
```

For building packages, contributing guidelines, and architecture details, see [**CONTRIBUTING.md**](CONTRIBUTING.md).

---

## 🤝 Contributing & Issues

- 🐛 **Issues & Feedback**: Report bugs or suggest features on [GitHub Issues](https://github.com/rishabh777dev/cadence/issues).
- 💡 **Discussions**: Start a discussion on [GitHub Discussions](https://github.com/rishabh777dev/cadence/discussions).

---

## 📄 License

Distributed under the [MIT License](LICENSE).