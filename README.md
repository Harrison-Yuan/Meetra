# 会译 Meetra

**简体中文** · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Русский](README.ru.md)

**开会时自动听写、翻译，会后自动出纪要。**

会译是一款为 macOS 设计的会议助手。开会时，它同时听电脑里的声音和麦克风里的话，实时写下双语逐字稿，把字幕浮在会议软件上方；会议结束后，按模板整理出纪要、结论和待办。语音识别在本机完成，会议内容不上传。

[下载最新版](https://github.com/Harrison-Yuan/Meetra/releases/latest) · [问题反馈](https://github.com/Harrison-Yuan/Meetra/issues) · [开发计划](docs/roadmap.md)

![实时面板](docs/screenshots/live-panel.png)

*实时面板：开始会议前，会议形式、字幕翻译与同声传译都在同一页。*

## 为什么用会译

- **边开会，边出字幕。** 电脑声音与麦克风两路同时听，整句译文写进记录，正在说的话按秒刷新草稿。
- **会后不用再整理。** 配好 AI 服务后，纪要、结论、待办自动生成，可以直接复制到飞书、邮件或文档。
- **线上、线下都能记。** 线上会议分「电脑 / 麦克风」两路；线下多人共用一支麦，也能按声音分出谁在说。
- **字幕不挡路。** 浮在会议软件上方，点击穿透、不抢焦点，默认不会出现在屏幕共享里。
- **数据留在自己电脑。** 识别、声纹与录音都在本机完成；API Key 只存系统钥匙串。

## 核心功能

### 实时双语逐字稿

电脑声音和麦克风同时进，安静时自动断句，逐句带时间与发言人。正在说的话会先出草稿，说完后落成整句；译文可以边听边看。

### 会后自动纪要

会中约 45 秒滚动更新，结束后按模板补一版完整纪要。内置周会、需求评审、复盘、面试、课程等 15 个模板，写出标题、摘要、议题、结论、待办和术语；超长会议会分块合并。逐字稿里标星的句子和你写的个人笔记会一起交给 AI，摘要、结论与待办优先覆盖这些重点。需要先配置一个 AI 服务，没配时仍可以使用听写与机翻字幕。

### 线下多人分人

线下会议只有一支麦克风时，会译按声纹把在场每个人标成发言人 1、2…，实时面板和记录页随声音切换标签。保留录音的会议结束后会按整场重算，两人连着说的话自动切开。记住过的人会存进本机声纹库：开会时在实时面板的「在座的人」里输入名字回车（或会后在结果卡里起名），下一场会议就会自动标出名字；只保存特征向量，不保留录音。

### 悬浮字幕

会议开始即自动显示（可在设置里关闭）。无边框、透明置顶、跨 Space、全屏应用上方可见；点击穿透不抢焦点，默认不进屏幕共享，字号与背景不透明度可调。

### 同声传译

按住右 Option（或窗口内按键）说中文，识别、翻译、合成后经 BlackHole 送进会议软件。只朗读翻译成功的译文，不会把原文念进会议。需要安装 BlackHole 2ch，设置页有下载、安装与切换默认输入的引导。

### 会议自动开始与结束

检测到 Zoom、腾讯会议、飞书、钉钉、Teams、Webex 等持续占用麦克风时，会译会在窗口顶部轻提示「要开始会议吗」，从不自己开始录音。会议软件挂断（不再占用麦克风）或没人说话超过设定时长后，会先提醒并倒计时，点「继续记录」就能留下；也可以在设置里改成直接结束或完全不处理。

### 记录、搜索与交付

按标题、逐字稿、译文和纪要搜索；逐句可改字、删掉误识别的句子、标星，还能写下自己的笔记并重新生成纪要。支持分组、归档、发言人改名、词库纠正与待办中心。可导出 Markdown、TXT、SRT、VTT 和单文件 HTML。

### 录音回放与媒体导入

两路录音会后混成一条 `audio.m4a`，可设保留天数；逐字稿点句即回放，支持暂停/继续与进度条。也可以导入音频或视频，离线识别成会议记录，导入过程中可取消。

### 上手与 macOS 集成

首次启动只需两步：授权麦克风 / 屏幕录制 →（可选）下载识别模型。菜单栏、全局右 Option、登录启动、单实例、截图插图、系统通知、会议应用检测与自动开始/结束都已接入。

界面语言支持简体中文、English、日本語、한국어、Русский，在「设置 → 常规 → 界面语言」切换，默认跟随系统；识别与纪要的语言仍按各自设置走。

## 界面

### 会议记录与纪要

![会议记录与纪要](docs/screenshots/meeting-records.png)

纪要按模板列出结论、待办和术语，逐字稿保留时间与发言人。

| 双语逐字稿 | 待办中心 |
| --- | --- |
| ![双语逐字稿](docs/screenshots/transcript.png) | ![待办中心](docs/screenshots/todo-center.png) |

## 常用操作

- **开始会议**：主界面点「开始会议」，或从菜单栏开始；会议软件占用麦克风时会自动提示。
- **暂停 / 结束**：会中控制条直接操作；结束后自动保存，配好 AI 服务会继续生成纪要。会议软件挂断或长时间没人说话时也会提醒结束，可点「继续记录」留下。
- **同声传译**：按住右 Option 说话，松开后译文送进会议软件。
- **字幕**：菜单栏「显示/隐藏字幕」；字号与不透明度在设置里调。
- **查看结果**：结束后的结果卡可复制纪要、导出 Markdown、查看逐字稿或去待办。

## 适合这些场景

- **线上会议**：Zoom、腾讯会议、飞书、钉钉、Teams 等，电脑声音与麦克风分开记。
- **线下多人**：一间会议室、一支麦克风，也能分出不同发言人。
- **跨语言沟通**：双语字幕、整句翻译，必要时按住右 Option 直接同传。
- **会后交付**：把纪要复制进飞书/邮件，或导出 SRT、HTML 给没参会的人。

## 隐私与数据

- 识别、声纹分人与录音都在本机完成，音频不上传。
- 开启字幕翻译时，只把文字发给翻译服务；可以随时在实时面板关掉。
- AI 纪要只把文字发给自配的 AI 服务；API Key 只存 macOS Keychain，不写进设置、日志或导出文件。
- 会议记录是 `session.json`，与 Cicada 旧版兼容；默认数据目录为 `~/Library/Application Support/HuiYi`，可在设置里更换。
- 不想要录音可以关闭「保留录音」；悬浮字幕也可以设为不在屏幕共享中出现。

## 下载与安装

安装包从 GitHub Releases 直接分发：**[下载最新版](https://github.com/Harrison-Yuan/Meetra/releases/latest)**

- macOS：下载 `Meetra_<版本>_aarch64.dmg`，打开后把「Meetra」拖进「应用程序」。
- 安装包暂未签名。首次打开若提示无法验证开发者，到「系统设置 → 隐私与安全性」点「仍要打开」。
- Windows：提供预览版安装包，功能仍以 macOS 为准。
- 首次启动：授权麦克风 / 屏幕录制 →（可选）下载识别模型。模型约 240 MB，支持断点续传与 SHA-256 校验；下载后即可离线听写。
- AI Key 可选：不配也能用本地听写与免费机翻；配好后 AI 翻译优先、机翻兜底。

## 系统要求

- macOS 13 (Ventura) 及以上；现成安装包为 Apple Silicon，Intel Mac 可从源码构建。
- 8 GB 内存起，16 GB 更稳；约 1 GB 可用空间，识别模型另占约 300 MB。
- 不需要独立显卡；首次下载模型需要联网，之后听写可离线。

| 平台 | 状态 |
| --- | --- |
| macOS | 主要支持：听写、翻译、纪要、悬浮字幕、同传与系统集成 |
| Windows | 预览：可编译、可启动；系统声音、悬浮字幕、同传等仍以 macOS 为主 |

## 已知限制

- Windows 版目前只做到「能编译、能启动」，系统声音、悬浮字幕、同声传译等还没有实现。
- 安装包尚未做 Developer ID 签名与公证，首次打开需要手动放行。
- 远程识别、视频链接下载、会议问答尚未实现；抢话重叠暂不拆分。
- 进程崩溃（而不是正常退出）时最多丢最近约 2 秒的逐字稿；保留录音的会议会在下次启动把残留录音恢复成单路 `audio.wav`。
- 屏幕共享防截屏、Carbon 兜底、开机启动等仍需要更多真机验证，详见 [docs/roadmap.md](docs/roadmap.md)。

## 鸣谢

会译最初由 **LingyiChen-AI** 以 C# / WPF 实现：<https://github.com/LingyiChen-AI/huiyi>。

本仓库是 Rust + Tauri 重写版，沿用原作的行为语义、算法与 `session.json` 数据格式，界面重新设计。感谢原作者，也感谢 sherpa-onnx、Silero VAD、CAM++、Tauri 等上游开源项目。

## 许可

本项目以 [Apache License 2.0](LICENSE) 发布。会译最初由 LingyiChen-AI 以 C# / WPF 实现，本仓库是 Rust + Tauri 重写版；上游归属、Cicada 移植说明与第三方组件见 [NOTICE](NOTICE)。

## 开发

技术栈：Rust 2021、Tauri 2、React + TypeScript + Vite。`huiyi-core` 是不依赖界面的领域层，`huiyi-platform` 负责 macOS 的 Keychain、麦克风、ScreenCaptureKit 等平台能力。

```bash
pnpm install
npm --prefix ui install

pnpm dev                                  # 启动 Vite + 编译 Rust + 打开窗口
./scripts/cargo-macos.sh check --workspace
./scripts/cargo-macos.sh test --workspace
```

前端单独调试、后端单独运行（两条终端）：

```bash
npm --prefix ui run dev
./scripts/cargo-macos.sh run -p huiyi-rust
```

只装了 Command Line Tools 的机器用 `./scripts/cargo-macos.sh`，它会补 Swift 兼容库搜索路径；装有完整 Xcode 的机器也可以直接 `cargo`。

### 命令行

不打开界面也能离线识别、导入和导出：

```bash
./scripts/cargo-macos.sh run -p huiyi-cli -- models
./scripts/cargo-macos.sh run -p huiyi-cli -- transcribe <wav>
./scripts/cargo-macos.sh run -p huiyi-cli -- import <file> --title 产品评审
./scripts/cargo-macos.sh run -p huiyi-cli -- export <会议 id> --format srt
```

更多参数见 `huiyi-cli --help`。模型默认优先国内镜像，下载后按固定 SHA-256 校验；`HUIYI_DATA` 可以指定数据目录。

### 目录

```text
crates/huiyi-core       领域层：会议记录、识别、VAD、翻译、纪要、声纹、词库、待办、同传、录音、导入导出、同步、配对、更新
crates/huiyi-platform   平台层：Keychain、麦克风、系统声音、播放、设备与虚拟麦克风、悬浮窗、登录项、通知、截图、权限
crates/huiyi-cli        命令行：模型管理、离线识别、VAD、会议模拟、翻译、语音合成、导入导出
src-tauri               桌面壳：Tauri 命令、事件、托盘、打包配置
ui                      React 界面（主窗口与悬浮字幕窗）
```

### 发布与自动更新

推 `v*` tag 触发 macOS 与 Windows 两条流水线。配好更新私钥后，发布会额外产出签名更新包与分平台更新清单，应用内「设置 → 关于 → 版本更新」可以直接升级。

- 公钥在 `src-tauri/tauri.conf.json`，可以公开；私钥不进仓库，本机放在 `~/.tauri/meetra.key`。
- 仓库 Secrets 需要 `TAURI_SIGNING_PRIVATE_KEY`；没配时照常出包，只是应用内更新退回手动下载。
- 详细步骤与验证记录见 [docs/roadmap.md](docs/roadmap.md) 与 `.github/workflows/release.yml`。

协作约定（硬规则、命令、验证方式）见 [AGENTS.md](AGENTS.md)。
