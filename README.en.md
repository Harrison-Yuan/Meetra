# 会译 Meetra

[简体中文](README.md) · **English** · [日本語](README.ja.md) · [한국어](README.ko.md) · [Русский](README.ru.md)

**Automatic transcription and translation while you meet, with a finished summary when you leave.**

Meetra is a meeting assistant built for macOS. While you meet, it listens to your computer audio and your microphone at the same time, writes a bilingual transcript in real time, and floats captions above your meeting app. When the meeting ends, it turns the conversation into a summary, decisions and action items from a template. Speech recognition runs locally; meeting content is never uploaded.

[Download the latest release](https://github.com/Harrison-Yuan/Meetra/releases/latest) · [Report an issue](https://github.com/Harrison-Yuan/Meetra/issues) · [Roadmap](docs/roadmap.md)

![Live panel](docs/screenshots/live-panel.png)

*Live panel: meeting type, subtitle translation and interpretation all on one page before you start.*

## Why Meetra

- **Captions while you meet.** Computer audio and microphone are heard together; finished translations go into the record while the sentence being spoken refreshes as a draft within seconds.
- **No more cleanup afterwards.** With an AI provider configured, summaries, decisions and action items are generated automatically and can be pasted straight into Feishu, email or a document.
- **Works online and in the room.** Online meetings use separate computer and microphone paths; a shared microphone in a meeting room can still be split by voice.
- **Captions stay out of the way.** They float above the meeting app, click through and never take focus, and are hidden from screen sharing by default.
- **Your data stays on your Mac.** Recognition, voiceprints and recordings run locally; API keys live only in the system keychain.

## Core features

### Live bilingual transcript

Computer audio and microphone feed in together. Silence splits sentences automatically, and each line carries a time and a speaker. The sentence being spoken appears as a draft first and settles into a final line when it ends; translations can be read as you listen.

### Automatic post-meeting summary

During a meeting the summary rolls about every 45 seconds; when it ends, a complete version is generated from the template. Fifteen built-in templates cover standups, requirement reviews, retros, interviews and lectures, and produce a title, summary, topics, decisions, action items and terms; very long meetings are chunked and merged. Starred lines in the transcript and your own notes are sent to the AI together, and the summary, decisions and action items prioritise them. An AI provider must be configured first; without one, transcription and machine-translated captions still work.

### Speaker separation in the room

When a meeting room has only one microphone, Meetra labels each person as Speaker 1, 2 and so on using voiceprints, switching labels in the live panel and record page as voices change. If the recording is kept, the whole meeting is re-diarized after it ends, splitting people who were merged into one line. People you remember go into an on-device voice library: type a name in the live panel's "In the room" row, or name them in the result card after the meeting, and later meetings will label them automatically. Only feature vectors are stored, never audio.

### Floating captions

They appear automatically when a meeting starts (and can be turned off in settings). Borderless, transparent and always on top, visible across Spaces and above full-screen apps; click-through and non-activating, hidden from screen sharing by default, with adjustable font size and background opacity.

### Simultaneous interpretation

Hold right Option (or the in-window key) and speak Chinese; the speech is recognized, translated, synthesized and sent into the meeting app through BlackHole. Only successful translations are spoken, never the original. BlackHole 2ch is required, and the settings page guides you through downloading, installing and switching the default input.

### Records, search and delivery

Search by title, transcript, translation and summary; edit a line, delete a misrecognized sentence, star lines, write your own notes and regenerate the summary. Groups, archiving, speaker renaming, glossary corrections and an action-item center are included. Export Markdown, TXT, SRT, VTT or a single-file HTML report.

### Recording playback and media import

The two audio paths are mixed into one `audio.m4a` after the meeting, with a configurable retention period; click a line to play it back, with pause/resume and a progress bar. You can also import audio or video and transcribe it offline into a meeting record, cancelling during import if needed.

### Onboarding and macOS integration

First launch takes two steps: grant microphone / screen recording access → (optionally) download the recognition model. The menu bar, global right Option, launch at login, single instance, screenshot insertion, system notifications, meeting app detection and "who is using the microphone" detection are all wired in.

The interface supports 简体中文, English, 日本語, 한국어 and Русский, switchable in Settings → General → Interface language, following the system by default. Recognition and summary languages still follow their own settings.

## Interface

### Meeting records and summaries

![Meeting records and summaries](docs/screenshots/meeting-records.png)

Summaries list decisions, action items and terms by template; the transcript keeps times and speakers.

| Bilingual transcript | Action items |
| --- | --- |
| ![Bilingual transcript](docs/screenshots/transcript.png) | ![Action items](docs/screenshots/todo-center.png) |

## Common actions

- **Start a meeting**: click "Start meeting" in the main window, or start from the menu bar.
- **Pause / end**: use the in-meeting controls; ending saves automatically, and a configured AI provider continues to generate the summary.
- **Interpretation**: hold right Option and speak; release to send the translation into the meeting app.
- **Captions**: show/hide from the menu bar; adjust font size and opacity in settings.
- **See the result**: the result card can copy the summary, export Markdown, open the transcript or go to action items.

## Good for these situations

- **Online meetings**: Zoom, Tencent Meeting, Feishu, DingTalk, Teams and others, with computer audio and microphone recorded separately.
- **Shared microphones**: one meeting room and one microphone, still split by speaker.
- **Cross-language communication**: bilingual captions and sentence-level translation, with hold-to-talk interpretation when needed.
- **Delivery afterwards**: paste the summary into Feishu/email, or export SRT or HTML for people who missed the meeting.

## Privacy and data

- Recognition, speaker separation and recordings all run on this Mac; audio is never uploaded.
- When subtitle translation is on, only text is sent to the translation service; you can turn it off from the live panel at any time.
- AI summaries send only text to the AI provider you configure; API keys live only in the macOS Keychain and are never written to settings, logs or exports.
- Meeting records are `session.json` and remain compatible with the original Cicada layout; the default data folder is `~/Library/Application Support/HuiYi` and can be changed in settings.
- Turn off "Keep local recordings" if you do not want them; floating captions can also be hidden from screen sharing.

## Download and installation

Installers are distributed directly from GitHub Releases: **[Download the latest release](https://github.com/Harrison-Yuan/Meetra/releases/latest)**

- macOS: download `Meetra_<version>_aarch64.dmg`, open it and drag "Meetra" into Applications.
- The installer is not signed yet. If macOS warns that the developer cannot be verified on first launch, open System Settings → Privacy & Security and click "Open Anyway".
- Windows: a preview installer is available, but features remain macOS-first.
- First launch: grant microphone / screen recording access → (optionally) download the recognition model. The model is about 240 MB, supports resumable downloads and SHA-256 verification, and enables offline transcription once downloaded.
- AI key optional: local transcription and free machine translation work without one; with a key, AI translation is preferred and machine translation is the fallback.

## System requirements

- macOS 13 (Ventura) or later; the prebuilt installer targets Apple Silicon, and Intel Macs can build from source.
- 8 GB of memory minimum, 16 GB is more comfortable; about 1 GB of free space, plus about 300 MB for the recognition model.
- No discrete GPU required; the first model download needs a network connection, after which transcription works offline.

| Platform | Status |
| --- | --- |
| macOS | Primary support: transcription, translation, summaries, floating captions, interpretation and system integration |
| Windows | Preview: compiles and starts; system audio, floating captions and interpretation remain macOS-first |

## Known limitations

- The Windows build only reaches "compiles and starts" for now; system audio, floating captions and simultaneous interpretation are not implemented.
- The installer is not yet signed with a Developer ID or notarized; the first launch must be allowed manually.
- Remote recognition, video-link downloads and meeting Q&A are not implemented; overlapping speech is not split yet.
- If the process crashes (rather than quitting normally), up to about 2 seconds of the most recent transcript may be lost; meetings with recordings kept recover the remaining audio as a single-path `audio.wav` on the next launch.
- Screen-sharing protection, the Carbon fallback and launch at login still need more real-device verification; see [docs/roadmap.md](docs/roadmap.md).

## Acknowledgements

Meetra was originally implemented by **LingyiChen-AI** in C# / WPF: <https://github.com/LingyiChen-AI/huiyi>.

This repository is a Rust + Tauri rewrite that keeps the original behaviour, algorithms and `session.json` data format while redesigning the interface. Thanks to the original author, and to sherpa-onnx, Silero VAD, CAM++, Tauri and the other upstream open-source projects.

## License

Released under the [Apache License 2.0](LICENSE). Meetra was originally implemented by LingyiChen-AI in C# / WPF; this repository is the Rust + Tauri rewrite. Upstream attribution, Cicada porting notes and third-party components are in [NOTICE](NOTICE).

## Development

Stack: Rust 2021, Tauri 2, React + TypeScript + Vite. `huiyi-core` is the UI-independent domain layer; `huiyi-platform` provides macOS capabilities such as the Keychain, microphone and ScreenCaptureKit.

```bash
pnpm install
npm --prefix ui install

pnpm dev                                  # start Vite + compile Rust + open the window
./scripts/cargo-macos.sh check --workspace
./scripts/cargo-macos.sh test --workspace
```

Run the frontend and backend separately for debugging (two terminals):

```bash
npm --prefix ui run dev
./scripts/cargo-macos.sh run -p huiyi-rust
```

On machines with only the Command Line Tools, use `./scripts/cargo-macos.sh`, which adds the Swift compatibility library search path; machines with a full Xcode installation can use `cargo` directly.

### Command line

Transcribe, import and export offline without opening the interface:

```bash
./scripts/cargo-macos.sh run -p huiyi-cli -- models
./scripts/cargo-macos.sh run -p huiyi-cli -- transcribe <wav>
./scripts/cargo-macos.sh run -p huiyi-cli -- import <file> --title "Product review"
./scripts/cargo-macos.sh run -p huiyi-cli -- export <meeting id> --format srt
```

See `huiyi-cli --help` for more options. Model downloads prefer the China mirror by default and are verified by a fixed SHA-256; `HUIYI_DATA` can point at a custom data folder.

### Layout

```text
crates/huiyi-core       Domain: meeting records, recognition, VAD, translation, summaries, voiceprints, glossary, todos, interpretation, recording, import/export, sync, pairing, updates
crates/huiyi-platform   Platform: Keychain, microphone, system audio, playback, devices and virtual microphone, floating window, login item, notifications, screenshots, permissions
crates/huiyi-cli        CLI: model management, offline recognition, VAD, meeting simulation, translation, speech synthesis, import/export
src-tauri               Desktop shell: Tauri commands, events, tray, packaging configuration
ui                      React interface (main window and the ?window=subtitle caption window)
```

### Release and auto-update

Pushing a `v*` tag triggers the macOS and Windows pipelines. With an update private key configured, the release also produces signed update bundles and per-platform manifests, so Settings → About → Version updates can upgrade in-app.

- The public key lives in `src-tauri/tauri.conf.json` and is safe to publish; the private key never enters the repository and stays at `~/.tauri/meetra.key`.
- The repository secret `TAURI_SIGNING_PRIVATE_KEY` is required; without it the build still succeeds, but in-app updates fall back to manual downloads.
- Detailed steps and verification notes are in [docs/roadmap.md](docs/roadmap.md) and `.github/workflows/release.yml`.

Collaboration conventions (hard rules, commands, verification) are in [AGENTS.md](AGENTS.md).
