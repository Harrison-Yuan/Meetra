import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AudioLines,
  FolderOpen,
  ListTodo,
  Mic,
  NotebookText,
  SlidersHorizontal,
} from "lucide-react";
import { api } from "./api";
import { formatClock, formatDuration } from "./format";
import { fill, resolveLang, useI18n } from "./i18n";
import type { Copy } from "./i18n/zh";
import { LiveView } from "./LiveView";
import { RecordsView } from "./RecordsView";
import { SetupView } from "./SetupView";
import { SettingsView } from "./SettingsView";
import { TodoView } from "./TodoView";
import type {
  ActivePlayback,
  AiProvider,
  AppInfo,
  AppSettings,
  AudioDevices,
  DataDirStatus,
  GlossaryTerm,
  LiveNotesPayload,
  MeetingDetectPayload,
  MeetingEndedPayload,
  MeetingEndPendingPayload,
  MeetingMode,
  MeetingStartedPayload,
  MeetingStatePayload,
  MeetingStatus,
  MicPayload,
  MigrateProgress,
  ModelFileStatus,
  ModelProgressPayload,
  MeetingNotes,
  NoteTemplate,
  NotesReadyPayload,
  PartialLine,
  ProviderPreset,
  RediarizedPayload,
  Session,
  SessionGroup,
  SessionSummary,
  TranscriptLine,
  VirtualMicInfo,
  VoiceGuessPayload,
  VoiceInfo,
} from "./types";

type View = "records" | "live" | "todos" | "settings";

const MEDIA_PATTERN =
  /\.(wav|mp3|m4a|aac|flac|ogg|opus|wma|mp4|mov|mkv|webm|avi|wmv)$/i;

function readError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

function newProvider(preset: ProviderPreset | undefined): AiProvider | null {
  if (!preset) return null;
  const random =
    globalThis.crypto?.randomUUID?.() ?? Math.random().toString(16).slice(2);
  return {
    id: random.replace(/-/g, "").slice(0, 10),
    preset: preset.id,
    name: preset.name,
    baseUrl: preset.baseUrl,
    model: preset.models[0] ?? "",
  };
}

/** 结果卡和「复制纪要」共用一份 Markdown；没有纪要时退回逐字稿。 */
function sessionMarkdown(session: Session, t: Copy): string {
  const notes = session.notes;
  if (!notes) {
    return [
      `# ${session.title}`,
      ...session.lines.map(
        (line) =>
          `- ${formatClock(line.t)} ${line.src}${line.dst ? `\n  ${line.dst}` : ""}`,
      ),
    ].join("\n\n");
  }
  const parts = [`# ${notes.title ?? session.title}`];
  if (notes.summary) parts.push(notes.summary);
  if (notes.topics.length > 0) {
    parts.push(
      `## ${t.notes.topics}\n` +
        notes.topics
          .map(
            (topic) =>
              `- ${formatClock(topic.start)} ${topic.title}${topic.summary ? `: ${topic.summary}` : ""}`,
          )
          .join("\n"),
    );
  }
  notes.sections?.forEach((section) => {
    if (section.items.length === 0) return;
    parts.push(
      `## ${section.title}\n` +
        section.items
          .map((item) => `- ${item.text}${item.owner ? ` · ${item.owner}` : ""}`)
          .join("\n"),
    );
  });
  const block = (title: string, items: MeetingNotes["conclusions"]) => {
    if (items.length === 0) return;
    parts.push(
      `## ${title}\n` +
        items
          .map((item) => `- ${item.text}${item.owner ? ` · ${item.owner}` : ""}`)
          .join("\n"),
    );
  };
  block(t.notes.conclusions, notes.conclusions);
  block(t.notes.todos, notes.todos);
  if (notes.terms.length > 0) {
    parts.push(
      `## ${t.notes.terms}\n` +
        notes.terms
          .map((term) => `- ${term.name}${term.note ? `: ${term.note}` : ""}`)
          .join("\n"),
    );
  }
  return parts.join("\n\n");
}

/** 结果卡里的发言人一行：输入名字回车，改名并记住声纹。 */
function ResultVoiceRow({
  voice,
  enrolled,
  onSave,
}: {
  voice: VoiceInfo;
  enrolled: boolean;
  onSave: (name: string) => void;
}) {
  const { t } = useI18n();
  const current = (voice.name || voice.guess || "").trim();
  const [draft, setDraft] = useState(current);
  useEffect(() => setDraft(current), [current]);
  const commit = () => {
    const next = draft.trim();
    if (next && next !== current) onSave(next);
  };
  return (
    <div className="voice-row">
      <span className="speaker">
        {fill(t.common.speakerN, { number: voice.number ?? voice.voice + 1 })}
      </span>
      <input
        className="voice-name"
        value={draft}
        placeholder={t.result.nameSpeakersPlaceholder}
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit();
            (event.target as HTMLInputElement).blur();
          }
        }}
      />
      {enrolled && (
        <span className="pill green">{t.records.voiceRemembered}</span>
      )}
    </div>
  );
}

export function App() {
  const { lang, t, setLang } = useI18n();
  // 打开就停在实时面板：开会是最高频的动作，不该先去历史列表里找入口。
  const [view, setView] = useState<View>("live");
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  // 事件回调里读不到最新的 settings，线下模式的判断走 ref。
  const roomModeRef = useRef(false);
  useEffect(() => {
    roomModeRef.current = settings?.meetingMode === "Room";
  }, [settings?.meetingMode]);
  const [presets, setPresets] = useState<ProviderPreset[]>([]);
  const [providerDraft, setProviderDraft] = useState<AiProvider | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [groups, setGroups] = useState<SessionGroup[]>([]);
  const [templates, setTemplates] = useState<NoteTemplate[]>([]);
  const [glossary, setGlossary] = useState<GlossaryTerm[]>([]);
  const [devices, setDevices] = useState<AudioDevices | null>(null);
  const [micInfo, setMicInfo] = useState<VirtualMicInfo | null>(null);
  const [previousInput, setPreviousInput] = useState<string | null>(null);
  const [pttOn, setPttOn] = useState(false);
  const pttActive = useRef(false);
  /** 分段模型的自动预取本次运行只尝试一次，失败留给用户在「本机模型」里手动补。 */
  const diarizationPrefetch = useRef(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  /** 自动保存的状态，设置页右上角显示。 */
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">(
    "idle",
  );
  const saveTimer = useRef<number | null>(null);
  const autoSaveReady = useRef(false);

  const [micOn, setMicOn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [systemAudioOn, setSystemAudioOn] = useState(false);
  const [systemAudioLevel, setSystemAudioLevel] = useState(0);
  const [systemAudioError, setSystemAudioError] = useState<string | null>(null);

  const [meeting, setMeeting] = useState<MeetingStatus>({
    state: "idle",
    sessionId: null,
    elapsedSeconds: 0,
    micEnabled: true,
  });
  const [meetingElapsed, setMeetingElapsed] = useState(0);
  const [meetingLines, setMeetingLines] = useState<TranscriptLine[]>([]);
  const [liveNotes, setLiveNotes] = useState<MeetingNotes | null>(null);
  const [modelStates, setModelStates] = useState<ModelFileStatus[]>([]);
  // 下载可能从首次引导发起、在实时面板继续，所以进度、排队与结果提示都放在 App 这一层：
  // 切换页面或设置标签只会卸载视图，下载本身与进度都不会丢。
  const [modelDownload, setModelDownload] =
    useState<ModelProgressPayload | null>(null);
  const [modelNotes, setModelNotes] = useState<Record<string, string>>({});
  const downloadingModel = useRef<string | null>(null);
  const downloadQueue = useRef<string[]>([]);
  const beginDownload = useRef<(model: string) => void>(() => {});
  const [partials, setPartials] = useState<PartialLine[]>([]);
  // 换数据目录可能复制几十 GB，进度、结果与错误都放在 App 层，切标签不会丢。
  const [dataDir, setDataDir] = useState<DataDirStatus | null>(null);
  const [dataMigration, setDataMigration] = useState<MigrateProgress | null>(
    null,
  );
  const [dataBusy, setDataBusy] = useState<string | null>(null);
  const [dataNote, setDataNote] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [meetingBusy, setMeetingBusy] = useState(false);
  const [meetingError, setMeetingError] = useState<string | null>(null);
  // 会后结果卡：保存成功才出现；纪要异步生成，notes-ready 到达后原地刷新。
  const [result, setResult] = useState<{
    session: Session;
    elapsed: number;
  } | null>(null);

  const [importing, setImporting] = useState(false);
  const [exportPath, setExportPath] = useState<string | null>(null);
  const [playing, setPlaying] = useState<ActivePlayback | null>(null);
  const [dropActive, setDropActive] = useState(false);
  /** 后台检测到的、正在通话的会议软件；点「开始会议」或「不用」后清空。 */
  const [meetingDetect, setMeetingDetect] =
    useState<MeetingDetectPayload | null>(null);
  /** 自动结束倒计时；null 表示没有。 */
  const [endPending, setEndPending] =
    useState<MeetingEndPendingPayload | null>(null);
  const [endSeconds, setEndSeconds] = useState(0);
  /** 声纹库会中认出的名字：声音编号 → 名字。 */
  const [liveVoiceNames, setLiveVoiceNames] = useState<Record<number, string>>(
    {},
  );
  /** 已经记住声纹的声音：芯片上打勾。 */
  const [liveVoiceEnrolled, setLiveVoiceEnrolled] = useState<
    Record<number, boolean>
  >({});
  /** 结果卡里的发言人；名字能对上声纹库的算已记住。 */
  const [resultVoices, setResultVoices] = useState<VoiceInfo[]>([]);
  const [resultEnrolled, setResultEnrolled] = useState<Record<number, boolean>>(
    {},
  );
  const [snapshots, setSnapshots] = useState<
    Array<{ id: string; t: number; url: string }>
  >([]);
  const [snapshotBusy, setSnapshotBusy] = useState(false);

  // 主界面要用的数据：会议、模板、设备、当前配置。引导没走完时先不取，
  // 免得在用户还没授权时就去枚举麦克风。
  const loadWorkspace = useCallback(async (nextSettings: AppSettings) => {
    const [
      nextInfo,
      nextSessions,
      nextPresets,
      nextMeeting,
      nextTemplates,
      nextGroups,
      nextGlossary,
      nextDevices,
      nextMicInfo,
    ] = await Promise.all([
      api.appInfo(),
      api.listSessions(),
      api.providerPresets(),
      api.meetingStatus(),
      api.listTemplates(),
      api.listGroups(),
      api.listGlossary(),
      api.audioDevices(),
      api.virtualMicInfo(),
    ]);
    setInfo(nextInfo);
    setSessions(nextSessions);
    setPresets(nextPresets);
    setMeeting(nextMeeting);
    setTemplates(nextTemplates);
    setGroups(nextGroups);
    setGlossary(nextGlossary);
    setDevices(nextDevices);
    setMicInfo(nextMicInfo);
    setMeetingElapsed(nextMeeting.elapsedSeconds);
    if (nextMeeting.sessionId) {
      const live = await api.getSession(nextMeeting.sessionId);
      if (live) setMeetingLines(live.lines);
    }

    const active =
      nextSettings.providers.find(
        (provider) => provider.id === nextSettings.activeProviderId,
      ) ?? nextSettings.providers[0];
    setProviderDraft(
      active ??
        newProvider(
          nextPresets.find((preset) => preset.id === "deepseek") ??
            nextPresets[0],
        ),
    );

    if (nextSessions[0]) {
      setSelectedId(nextSessions[0].id);
      setSession(await api.getSession(nextSessions[0].id));
    }
  }, []);

  // 结果卡要用：本场有哪些声音，哪些名字已经在声纹库里。
  const loadResultVoices = useCallback(async (sessionId: string) => {
    try {
      const [list, profiles] = await Promise.all([
        api.sessionVoices(sessionId),
        api.voiceLibrary(),
      ]);
      setResultVoices(list);
      const known = new Set(
        profiles.map((profile) => profile.name.trim().toLowerCase()),
      );
      const enrolled: Record<number, boolean> = {};
      for (const voice of list) {
        const name = (voice.name || voice.guess || "").trim();
        if (name && known.has(name.toLowerCase())) enrolled[voice.voice] = true;
      }
      setResultEnrolled(enrolled);
    } catch {
      setResultVoices([]);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const nextSettings = await api.loadSettings();
        setSettings(nextSettings);
        if (!nextSettings.onboardingDone) return;
        await loadWorkspace(nextSettings);
      } catch (reason) {
        setError(readError(reason));
      } finally {
        setLoading(false);
      }
    })();
  }, [loadWorkspace]);

  // 界面语言：设置里选了具体语言就用它；「跟随系统」按系统首选语言解析。
  useEffect(() => {
    if (!settings) return;
    const next = resolveLang(
      settings.uiLanguage,
      info?.systemLanguage ?? navigator.language,
    );
    if (next !== lang) setLang(next);
  }, [settings?.uiLanguage, info?.systemLanguage, lang, setLang, settings]);

  // 改动即保存：防抖 400ms，拖滑块时不会每一帧都写盘。第一次加载不算改动。
  useEffect(() => {
    if (!settings) return;
    if (!autoSaveReady.current) {
      autoSaveReady.current = true;
      return;
    }
    setSaveState("saving");
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      api
        .saveSettings(settings)
        .then(() => setSaveState("saved"))
        .catch((reason) => {
          setSaveState("idle");
          setError(readError(reason));
        });
    }, 400);
  }, [settings]);

  useEffect(() => {
    const id = providerDraft?.id;
    if (!id) {
      setHasKey(false);
      return;
    }
    api
      .hasProviderKey(id)
      .then(setHasKey)
      .catch(() => setHasKey(false));
  }, [providerDraft?.id]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 5000);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen<MicPayload>("mic-event", (event) => {
      if (event.payload.error) {
        setMicError(event.payload.error);
        setMicOn(false);
        setMicLevel(0);
      } else if (event.payload.level != null) {
        setMicLevel(event.payload.level);
      }
    })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen<MicPayload>("system-audio-event", (event) => {
      if (event.payload.error) {
        setSystemAudioError(event.payload.error);
        setSystemAudioOn(false);
        setSystemAudioLevel(0);
      } else if (event.payload.level != null) {
        setSystemAudioLevel(event.payload.level);
      }
    })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const stops: Array<() => void> = [];
    const add = (stop: Promise<() => void>) => {
      stop
        .then((unlisten) => {
          if (disposed) unlisten();
          else stops.push(unlisten);
        })
        .catch(() => {});
    };

    add(
      listen<MeetingStatePayload>("meeting-state", (event) => {
        setMeeting((previous) => ({ ...previous, state: event.payload.state }));
        if (event.payload.state === "idle") {
          setEndPending(null);
          setMeetingDetect(null);
        }
      }),
    );
    add(
      listen<MeetingDetectPayload>("meeting-detect", (event) => {
        setMeetingDetect(event.payload);
      }),
    );
    add(
      listen<MeetingEndPendingPayload | null>(
        "meeting-end-pending",
        (event) => {
          setEndPending(event.payload);
        },
      ),
    );
    add(
      listen<VoiceGuessPayload>("voice-guess", (event) => {
        setLiveVoiceNames((previous) => ({
          ...previous,
          [event.payload.voice]: event.payload.name,
        }));
        // 认出来了就说明这个人已经在声纹库里。
        setLiveVoiceEnrolled((previous) => ({
          ...previous,
          [event.payload.voice]: true,
        }));
      }),
    );
    add(
      listen<MeetingStartedPayload>("meeting-started", (event) => {
        setMeeting((previous) => ({
          ...previous,
          state: "listening",
          sessionId: event.payload.sessionId,
        }));
        setMeetingLines([]);
        setPartials([]);
        setLiveNotes(null);
        setSnapshots([]);
        setMeetingElapsed(0);
        setMeetingError(null);
        setMeetingDetect(null);
        setEndPending(null);
        setLiveVoiceNames({});
        setLiveVoiceEnrolled({});
      }),
    );
    add(
      listen<TranscriptLine>("live-line", (event) => {
        const line = event.payload;
        setMeetingLines((previous) => {
          const exists = previous.some((item) => item.id === line.id);
          const next = exists
            ? previous.map((item) => (item.id === line.id ? line : item))
            : [...previous, line];
          next.sort((a, b) => a.t - b.t);
          return next;
        });
        // 线下会议整场只有一个麦克风通道，所有句子都用来清掉麦克风草稿。
        const source = roomModeRef.current
          ? "mic"
          : line.speaker === "me"
            ? "mic"
            : "system";
        setPartials((previous) =>
          previous.filter((partial) => partial.source !== source),
        );
      }),
    );
    add(
      listen<PartialLine>("partial", (event) => {
        const partial = event.payload;
        setPartials((previous) => [
          ...previous.filter((item) => item.source !== partial.source),
          partial,
        ]);
      }),
    );
    add(
      listen<LiveNotesPayload>("notes-live", (event) => {
        setLiveNotes(event.payload.notes);
      }),
    );
    add(
      listen<MeetingEndedPayload>("meeting-ended", () => {
        setPartials([]);
        setSnapshots([]);
        setMessage(t.app.meetingSaved);
        api
          .refreshSessions()
          .then(setSessions)
          .catch(() => {});
      }),
    );
    add(
      listen<NotesReadyPayload>("notes-ready", (event) => {
        const sessionId = event.payload.sessionId;
        api
          .refreshSessions()
          .then(setSessions)
          .catch(() => {});
        api
          .getSession(sessionId)
          .then((latest) => {
            if (latest) {
              setSession((previous) =>
                previous && previous.id === sessionId ? latest : previous,
              );
              setLiveNotes(latest.notes ?? null);
              // 结果卡通常先于纪要出现，纪要落地后原地补上。
              setResult((previous) =>
                previous && previous.session.id === sessionId
                  ? { ...previous, session: latest }
                  : previous,
              );
            }
          })
          .catch(() => {});
        setMessage(t.app.notesReady);
      }),
    );
    add(
      listen<RediarizedPayload>("rediarized", (event) => {
        const sessionId = event.payload.sessionId;
        api
          .refreshSessions()
          .then(setSessions)
          .catch(() => {});
        api
          .getSession(sessionId)
          .then((latest) => {
            if (latest) {
              setSession((previous) =>
                previous && previous.id === sessionId ? latest : previous,
              );
            }
          })
          .catch(() => {});
        // 整场重分人后声音编号会变，结果卡上的名字也要跟着更新。
        void loadResultVoices(sessionId);
        setMessage(fill(t.app.rediarized, { count: event.payload.speakers }));
      }),
    );

    return () => {
      disposed = true;
      stops.forEach((stop) => stop());
    };
  }, []);

  // 下载统一由 App 发起：视图卸载只是不再显示，进度、排队与结果都不受影响。
  const finishModelDownload = useCallback(
    (model: string, failure?: string) => {
      if (downloadingModel.current !== model) return;
      downloadingModel.current = null;
      setModelDownload(null);
      api.modelStatus().then(setModelStates).catch(() => {});
      const cancelled = !!failure && failure.includes("取消");
      if (failure) {
        downloadQueue.current = [];
        setModelNotes((previous) => ({
          ...previous,
          [model]: cancelled ? t.app.modelCancelled : failure,
        }));
        if (!cancelled) setError(failure);
        return;
      }
      setModelNotes((previous) => ({ ...previous, [model]: t.app.modelVerified }));
      const next = downloadQueue.current.shift();
      if (next) beginDownload.current(next);
    },
    [t],
  );

  const beginModelDownload = useCallback(
    (model: string) => {
      downloadingModel.current = model;
      setModelNotes((previous) => {
        if (!(model in previous)) return previous;
        const next = { ...previous };
        delete next[model];
        return next;
      });
      setModelDownload({ model, downloaded: 0, total: 0 });
      api.downloadModel(model).catch((reason) => {
        finishModelDownload(
          model,
          reason instanceof Error ? reason.message : String(reason),
        );
      });
    },
    [finishModelDownload],
  );

  useEffect(() => {
    beginDownload.current = beginModelDownload;
  }, [beginModelDownload]);

  const requestModelDownload = useCallback(
    (model: string) => {
      if (!model || downloadingModel.current === model) return;
      // 同一时间只跑一个下载：并发写同一批 .part 会互相踩。
      if (downloadingModel.current) {
        downloadQueue.current = [
          ...downloadQueue.current.filter((id) => id !== model),
          model,
        ];
        return;
      }
      beginModelDownload(model);
    },
    [beginModelDownload],
  );

  const requestModelDownloads = useCallback(
    (models: string[]) => {
      const fresh = models.filter(
        (id) => id && id !== downloadingModel.current && !downloadQueue.current.includes(id),
      );
      if (fresh.length === 0) return;
      downloadQueue.current = [...downloadQueue.current, ...fresh];
      if (!downloadingModel.current) {
        const next = downloadQueue.current.shift();
        if (next) beginModelDownload(next);
      }
    },
    [beginModelDownload],
  );

  const cancelModelDownload = useCallback((model: string) => {
    downloadQueue.current = [];
    setModelNotes((previous) => ({ ...previous, [model]: t.app.modelCancelling }));
    api.cancelModelDownload().catch(() => {});
  }, [t]);

  // 保留录音 + 声纹分人才会用到分段模型；条件满足就提前下载，避免会后才发现缺模型。
  useEffect(() => {
    if (!settings || diarizationPrefetch.current) return;
    if (!settings.keepAudio || !settings.speakerVoices) return;
    if (meeting.state !== "idle" || modelDownload) return;
    const asr = modelStates.find((model) => model.id === settings.asrModel);
    const diarization = modelStates.find((model) => model.id === "diarization");
    if (!asr?.ready || !diarization || diarization.ready) return;
    diarizationPrefetch.current = true;
    requestModelDownload("diarization");
  }, [
    settings,
    modelStates,
    meeting.state,
    modelDownload,
    requestModelDownload,
  ]);

  // 识别模型是否就绪：没下载时在顶部提醒，并随下载完成自动刷新。
  useEffect(() => {
    const refresh = () => {
      api.modelStatus().then(setModelStates).catch(() => {});
    };
    refresh();
    let disposed = false;
    const stops: Array<() => void> = [];
    const add = (stop: Promise<() => void>) => {
      stop
        .then((unlisten) => {
          if (disposed) unlisten();
          else stops.push(unlisten);
        })
        .catch(() => {});
    };

    add(listen<ModelProgressPayload>("model-progress", (event) => {
      // 只认当前这次下载，取消后残留的事件不会把进度条又点亮。
      if (downloadingModel.current !== event.payload.model) return;
      setModelDownload(event.payload);
    }));
    add(
      listen<{ model: string }>("model-ready", (event) => {
        // 下载结束（成功）后清掉进度并接着补队列里的下一个；实时面板据此把「下载中」换回可开始。
        finishModelDownload(event.payload.model);
        refresh();
      }),
    );
    add(
      listen<string>("model-error", (event) => {
        // 会后自动重分人时的后台下载失败：不影响界面上正在进行的下载。
        setModelDownload((previous) =>
          previous && previous.model === event.payload ? null : previous,
        );
        setMessage(
          event.payload === "diarization"
            ? t.app.diarizationFailed
            : t.app.modelFailed,
        );
        refresh();
      }),
    );

    return () => {
      disposed = true;
      stops.forEach((stop) => stop());
    };
  }, [finishModelDownload, t]);

  useEffect(() => {
    if (meeting.state !== "listening") return;
    const timer = window.setInterval(
      () => setMeetingElapsed((previous) => previous + 1),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [meeting.state]);

  // 按设置自动开关悬浮字幕窗：会议结束或选了「纪要」模式就收起来。
  useEffect(() => {
    const wanted =
      meeting.state !== "idle" && settings?.display === "Subtitles";
    const action = wanted ? api.subtitleShow() : api.subtitleHide();
    action.catch(() => {});
  }, [meeting.state, settings?.display]);

  // 设置里的试听只是临时检查：离开设置页就停掉，避免和会议监听各说各话。
  useEffect(() => {
    if (view === "settings") return;
    if (micOn) {
      void api.stopMic().catch(() => {});
      setMicOn(false);
      setMicLevel(0);
    }
    if (systemAudioOn) {
      void api.stopSystemAudio().catch(() => {});
      setSystemAudioOn(false);
      setSystemAudioLevel(0);
    }
  }, [view, micOn, systemAudioOn]);

  // 自动结束倒计时：后台只推送截止时间，界面每秒刷新剩余秒数。
  useEffect(() => {
    if (!endPending) return;
    const tick = () =>
      setEndSeconds(
        Math.max(0, Math.ceil((endPending.deadlineMs - Date.now()) / 1000)),
      );
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [endPending]);

  // 播放进度：播完就收起；暂停时留着进度条，方便继续。
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      api
        .playbackStatus()
        .then((status) => {
          if (!status.playing && !status.paused) {
            setPlaying(null);
            return;
          }
          setPlaying((previous) =>
            previous
              ? {
                  ...previous,
                  paused: status.paused,
                  positionSeconds: status.positionSeconds,
                  durationSeconds: status.durationSeconds,
                }
              : previous,
          );
        })
        .catch(() => {});
    }, 500);
    return () => window.clearInterval(timer);
  }, [playing?.lineId]);

  // 按住右 Option 做同传：识别 → 翻译 → 朗读。
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code !== "AltRight" || pttActive.current) return;
      event.preventDefault();
      pttActive.current = true;
      setPttOn(true);
      api.pttStart().catch((reason) => {
        pttActive.current = false;
        setPttOn(false);
        setError(readError(reason));
      });
    };
    const release = () => {
      if (!pttActive.current) return;
      pttActive.current = false;
      setPttOn(false);
      api
        .pttRelease()
        .then((result) => {
          if (!result) {
            setMessage(t.app.noSpeech);
            return;
          }
          if (result.spoke) {
            setMessage(
              fill(t.app.interpretSpoken, {
                text: result.translation ?? result.source,
              }),
            );
          } else if (!result.translation) {
            setMessage(fill(t.app.interpretNotSpoken, { text: result.source }));
          } else {
            setMessage(fill(t.app.interpreted, { text: result.source }));
          }
        })
        .catch((reason) => setError(readError(reason)));
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== "AltRight") return;
      event.preventDefault();
      release();
    };
    const blur = () => {
      if (!pttActive.current) return;
      pttActive.current = false;
      setPttOn(false);
      api.pttCancel().catch(() => {});
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [t]);

  // 全局右 Option（原生 event tap）：任意前台应用里按住说话。
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen<string>("ptt-hotkey", (event) => {
      if (event.payload === "press") {
        if (pttActive.current) return;
        pttActive.current = true;
        setPttOn(true);
        api.pttStart().catch((reason) => {
          pttActive.current = false;
          setPttOn(false);
          setError(readError(reason));
        });
      } else if (event.payload === "release") {
        if (!pttActive.current) return;
        pttActive.current = false;
        setPttOn(false);
        api
          .pttRelease()
          .then((result) => {
            if (!result) {
              setMessage(t.app.noSpeech);
              return;
            }
            if (result.spoke) {
              setMessage(
                fill(t.app.interpretSpoken, {
                  text: result.translation ?? result.source,
                }),
              );
            } else if (!result.translation) {
              setMessage(
                fill(t.app.interpretNotSpoken, { text: result.source }),
              );
            } else {
              setMessage(fill(t.app.interpreted, { text: result.source }));
            }
          })
          .catch((reason) => setError(readError(reason)));
      }
    })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [t]);

  // 把音频/视频拖进窗口直接导入。
  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    import("@tauri-apps/api/webview")
      .then(({ getCurrentWebview }) =>
        getCurrentWebview().onDragDropEvent((event) => {
          const payload = event.payload;
          if (payload.type === "enter" || payload.type === "over") {
            setDropActive(true);
          } else if (payload.type === "leave") {
            setDropActive(false);
          } else if (payload.type === "drop") {
            setDropActive(false);
            const path = payload.paths.find((item) => MEDIA_PATTERN.test(item));
            if (!path) {
              setError(t.app.dropNotMedia);
              return;
            }
            void importFile(path);
          }
        }),
      )
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      stop?.();
    };
    // importFile 只依赖稳定的 setter 和 api，不需要重新注册。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  const patchSettings = (patch: Partial<AppSettings>) => {
    setSettings((previous) =>
      previous ? { ...previous, ...patch } : previous,
    );
  };

  /** 服务商信息既在草稿里编辑，也立即并回设置，自动保存才能跟上。 */
  const mergeProvider = (current: AppSettings, provider: AiProvider) => ({
    ...current,
    providers: [
      ...current.providers.filter((item) => item.id !== provider.id),
      provider,
    ],
    activeProviderId: provider.id,
  });

  const patchProvider = (patch: Partial<AiProvider>) => {
    if (!providerDraft) return;
    const next = { ...providerDraft, ...patch };
    setProviderDraft(next);
    setSettings((previous) =>
      previous ? mergeProvider(previous, next) : previous,
    );
  };

  const selectSession = async (id: string) => {
    setSelectedId(id);
    setSession(null);
    setExportPath(null);
    // 换一场会议时停掉上一场的播放，免得声音还在响却没有进度条。
    if (playing) {
      setPlaying(null);
      void api.stopPlayback().catch(() => {});
    }
    setLoading(true);
    try {
      setSession(await api.getSession(id));
    } catch (reason) {
      setError(readError(reason));
    } finally {
      setLoading(false);
    }
  };

  const refresh = async (preferId?: string) => {
    setLoading(true);
    try {
      const list = await api.refreshSessions();
      setSessions(list);
      api
        .listGroups()
        .then(setGroups)
        .catch(() => {});
      const nextId =
        preferId ??
        (selectedId && list.some((item) => item.id === selectedId)
          ? selectedId
          : (list[0]?.id ?? null));
      setSelectedId(nextId);
      setSession(nextId ? await api.getSession(nextId) : null);
    } catch (reason) {
      setError(readError(reason));
    } finally {
      setLoading(false);
    }
  };

  const createDemo = async () => {
    setLoading(true);
    try {
      const created = await api.createDemoSession();
      await refresh(created.id);
      setMessage(t.app.demoCreated);
    } catch (reason) {
      setError(readError(reason));
    } finally {
      setLoading(false);
    }
  };

  const requireDraft = (): AiProvider => {
    if (!providerDraft) throw new Error(t.app.noProvider);
    return providerDraft;
  };

  const ensureKey = async (provider: AiProvider) => {
    const key = keyInput.trim();
    if (!key) return;
    await api.saveProviderKey(provider.id, key);
    setHasKey(true);
    setKeyInput("");
  };

  const saveKey = async () => {
    try {
      const provider = requireDraft();
      if (!keyInput.trim()) {
        setError(t.app.pasteKeyFirst);
        return;
      }
      setBusy(t.app.savingKey);
      await api.saveProviderKey(provider.id, keyInput.trim());
      setHasKey(true);
      setKeyInput("");
      setMessage(t.app.keySaved);
    } catch (reason) {
      setError(readError(reason));
    } finally {
      setBusy(null);
    }
  };

  const deleteKey = async () => {
    try {
      const provider = requireDraft();
      setBusy(t.app.deletingKey);
      await api.deleteProviderKey(provider.id);
      setHasKey(false);
      setMessage(t.app.keyDeleted);
    } catch (reason) {
      setError(readError(reason));
    } finally {
      setBusy(null);
    }
  };

  const checkProvider = async () => {
    try {
      const provider = requireDraft();
      setBusy(t.app.checkingConnection);
      await ensureKey(provider);
      await api.checkProvider(provider);
      setMessage(t.app.connectionOk);
    } catch (reason) {
      setError(readError(reason));
    } finally {
      setBusy(null);
    }
  };

  const fetchModels = async () => {
    try {
      const provider = requireDraft();
      setBusy(t.app.fetchingModels);
      await ensureKey(provider);
      const list = await api.fetchModels(provider);
      setModels(list);
      if (list[0]) patchProvider({ model: list[0] });
      setMessage(fill(t.app.modelsFetched, { count: list.length }));
    } catch (reason) {
      setError(readError(reason));
    } finally {
      setBusy(null);
    }
  };

  const selectProvider = (provider: AiProvider) => {
    setProviderDraft(provider);
    setSettings((previous) =>
      previous ? mergeProvider(previous, provider) : previous,
    );
    setKeyInput("");
    setModels([]);
    setMessage(null);
  };

  const changePreset = (presetId: string) => {
    const preset = presets.find((item) => item.id === presetId);
    if (!preset) return;
    setModels([]);
    const base = providerDraft ?? newProvider(preset);
    if (!base) return;
    const next: AiProvider = {
      ...base,
      preset: preset.id,
      name: preset.name,
      baseUrl: preset.baseUrl,
      model: preset.models[0] ?? "",
    };
    setProviderDraft(next);
    setSettings((previous) =>
      previous ? mergeProvider(previous, next) : previous,
    );
  };

  const newProviderFromDefault = () => {
    const preset = presets.find((item) => item.id === "deepseek") ?? presets[0];
    const provider = newProvider(preset);
    if (!provider) return;
    setProviderDraft(provider);
    setSettings((previous) =>
      previous ? mergeProvider(previous, provider) : previous,
    );
    setKeyInput("");
    setModels([]);
    setMessage(null);
  };

  const toggleMic = async () => {
    try {
      if (micOn) {
        await api.stopMic();
        setMicOn(false);
        setMicLevel(0);
      } else {
        setMicError(null);
        await api.startMic();
        setMicOn(true);
      }
    } catch (reason) {
      setMicError(readError(reason));
      setMicOn(false);
    }
  };

  const toggleSystemAudio = async () => {
    try {
      if (systemAudioOn) {
        await api.stopSystemAudio();
        setSystemAudioOn(false);
        setSystemAudioLevel(0);
      } else {
        setSystemAudioError(null);
        await api.startSystemAudio();
        setSystemAudioOn(true);
      }
    } catch (reason) {
      setSystemAudioError(readError(reason));
      setSystemAudioOn(false);
    }
  };

  /** 后端按设置里的会议形式决定麦克风怎么分人；改动交给自动保存落盘。 */
  const selectMeetingMode = (mode: MeetingMode) => {
    patchSettings({ meetingMode: mode });
  };

  /** 字幕翻译开关：会中立即生效，下一场会议沿用。 */
  const changeTranslation = (enabled: boolean) => {
    patchSettings({ translationOn: enabled });
    if (meeting.state === "listening" || meeting.state === "paused") {
      api
        .setMeetingTranslation(enabled)
        .catch((reason) => setMeetingError(readError(reason)));
    }
  };

  /** 字幕译入语言：会中只影响之后的新句子。 */
  const changeTargetLanguage = (target: string) => {
    patchSettings({ target });
    if (meeting.state === "listening" || meeting.state === "paused") {
      const dstLang =
        target === "auto" ? (info?.systemLanguage ?? "zh-CN") : target;
      api
        .setMeetingTarget(dstLang)
        .catch((reason) => setMeetingError(readError(reason)));
    }
  };

  /** 同传译成什么语言；按住说话时才用到，改完下一句就生效。 */
  const changeSpeakTarget = (speakTarget: string) => {
    patchSettings({ speakTarget });
  };

  /** 开会检测提示里的「不用」：这场通话不再提示。 */
  const dismissMeetingDetect = async () => {
    if (!meetingDetect) return;
    const appId = meetingDetect.appId;
    setMeetingDetect(null);
    try {
      await api.dismissMeetingDetect(appId);
    } catch {
      // 记不住也无妨：本轮提示已经收起。
    }
  };

  /** 自动结束倒计时里的「继续记录」。 */
  const keepGoingMeeting = async () => {
    try {
      await api.keepGoingMeeting();
      setEndPending(null);
    } catch (reason) {
      setMeetingError(readError(reason));
    }
  };

  const startMeeting = async () => {
    setMeetingBusy(true);
    setMeetingError(null);
    setResult(null);
    setResultVoices([]);
    setResultEnrolled({});
    setMeetingDetect(null);
    try {
      const status = await api.startMeeting();
      setMeeting(status);
      setMeetingElapsed(status.elapsedSeconds);
      setMeetingLines([]);
      setPartials([]);
      setSnapshots([]);
      setView("live");
      setMessage(t.app.meetingStarted);
    } catch (reason) {
      setMeetingError(readError(reason));
      setView("live");
    } finally {
      setMeetingBusy(false);
    }
  };

  const togglePauseMeeting = async () => {
    try {
      const next = await api.pauseMeeting(meeting.state === "listening");
      setMeeting((previous) => ({ ...previous, state: next }));
    } catch (reason) {
      setMeetingError(readError(reason));
    }
  };

  const stopMeeting = async () => {
    const elapsed = meetingElapsed;
    setMeetingBusy(true);
    try {
      const saved = await api.stopMeeting();
      setMeeting({
        state: "idle",
        sessionId: null,
        elapsedSeconds: 0,
        micEnabled: true,
      });
      setPartials([]);
      if (saved) {
        const [list, latest] = await Promise.all([
          api.refreshSessions(),
          api.getSession(saved),
        ]);
        setSessions(list);
        if (latest) {
          // 结束就把结果摆到眼前：纪要、结论、待办和下一步动作。
          setSelectedId(saved);
          setSession(latest);
          setResult({ session: latest, elapsed });
          // 线下会议顺便让用户给发言人起名并记住声纹。
          void loadResultVoices(saved);
        }
      } else {
        setMessage(t.app.nothingSaved);
      }
    } catch (reason) {
      setMeetingError(readError(reason));
    } finally {
      setMeetingBusy(false);
    }
  };

  /** 会中起名：改名并记住声纹，下一场自动认出来。 */
  const nameLiveVoice = async (voice: number, name: string) => {
    const sessionId = meeting.sessionId;
    const clean = name.trim();
    if (!sessionId || !clean) return;
    try {
      await api.renameSpeaker(sessionId, voice, clean);
      setLiveVoiceNames((previous) => ({ ...previous, [voice]: clean }));
      // 声纹可能还没攒够；记不住也不影响改名。
      const enrolled = await api
        .enrollVoice(sessionId, voice, clean)
        .catch(() => false);
      if (enrolled) {
        setLiveVoiceEnrolled((previous) => ({ ...previous, [voice]: true }));
        setMessage(fill(t.app.rememberedVoice, { name: clean }));
      }
    } catch (reason) {
      setMeetingError(readError(reason));
    }
  };

  /** 结果卡起名：改名并记住声纹，卡上的名字立即更新。 */
  const nameResultVoice = async (voice: VoiceInfo, name: string) => {
    if (!result) return;
    const clean = name.trim();
    if (!clean) return;
    const sessionId = result.session.id;
    try {
      await api.renameSpeaker(sessionId, voice.voice, clean);
      let enrolled = false;
      if (voice.hasVector) {
        enrolled = await api
          .enrollVoice(sessionId, voice.voice, clean)
          .catch(() => false);
      }
      await loadResultVoices(sessionId);
      const latest = await api.getSession(sessionId);
      if (latest) {
        setResult((previous) =>
          previous && previous.session.id === sessionId
            ? { ...previous, session: latest }
            : previous,
        );
      }
      if (enrolled) setMessage(fill(t.app.rememberedVoice, { name: clean }));
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const closeResult = () => {
    setResult(null);
    setResultVoices([]);
    setResultEnrolled({});
  };

  const copyResult = () => {
    if (!result) return;
    navigator.clipboard
      .writeText(sessionMarkdown(result.session, t))
      .then(() => setMessage(t.app.notesCopied))
      .catch((reason) => setError(readError(reason)));
  };

  const exportResult = async (format = "md") => {
    if (!result) return;
    try {
      const exported = await api.exportSession(result.session.id, format);
      setExportPath(exported.path);
      setMessage(
        format === "html" ? t.app.shareExported : t.app.exported,
      );
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const openResultTranscript = () => {
    if (!result) return;
    const id = result.session.id;
    setResult(null);
    setView("records");
    void selectSession(id);
  };

  const openResultTodos = () => {
    setResult(null);
    setView("todos");
  };

  const captureSnapshot = async () => {
    setSnapshotBusy(true);
    try {
      const created = await api.captureSnapshot();
      const url = await api.sessionSnapshotData(
        created.sessionId,
        created.snapshot.fileName,
      );
      setSnapshots((previous) => [
        ...previous,
        { id: created.snapshot.id, t: created.snapshot.t, url },
      ]);
      setMessage(t.app.snapshotInserted);
    } catch (reason) {
      const text = readError(reason);
      if (text.includes("取消")) setMessage(t.app.snapshotCancelled);
      else setError(text);
    } finally {
      setSnapshotBusy(false);
    }
  };

  const toggleMeetingMic = async () => {
    try {
      const enabled = await api.setMeetingMic(!meeting.micEnabled);
      setMeeting((previous) => ({ ...previous, micEnabled: enabled }));
    } catch (reason) {
      setMeetingError(readError(reason));
    }
  };

  const openDataDir = () => {
    api.openDataDir().catch((reason) => setError(readError(reason)));
  };

  const refreshDataDir = useCallback(() => {
    api
      .dataDirStatus()
      .then(setDataDir)
      .catch(() => {});
  }, []);

  // 启动就查一次：用户选的数据目录访问不到时，横幅要出现在任何页面上。
  useEffect(() => {
    refreshDataDir();
  }, [refreshDataDir]);

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | null = null;
    listen<MigrateProgress>("data-migrate-progress", (event) =>
      setDataMigration(event.payload),
    )
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      stop?.();
    };
  }, []);

  /// 换目录或恢复默认；空目录会先把现有数据复制过去，重启后生效。
  const applyDataDir = async (path: string | null) => {
    setDataError(null);
    setDataNote(null);
    setDataBusy(path ? t.app.copyingData : t.app.restoringDefault);
    try {
      setDataNote(await api.setDataDir(path));
      refreshDataDir();
    } catch (reason) {
      setDataError(readError(reason));
    } finally {
      setDataBusy(null);
      setDataMigration(null);
    }
  };

  const pickDataDir = async () => {
    setDataError(null);
    try {
      const picked = await api.pickDataFolder();
      if (picked) await applyDataDir(picked);
    } catch (reason) {
      setDataError(readError(reason));
    }
  };

  const cancelDataMigration = () => {
    setDataBusy(t.app.cancellingMigration);
    api.cancelDataMigration().catch(() => {});
  };

  const restartApp = async () => {
    // 设置是 400ms 防抖写的，重启前先把当前改动落盘。
    if (settings) {
      await api.saveSettings(settings).catch(() => {});
    }
    api.restartApp().catch((reason) => setDataError(readError(reason)));
  };

  const refreshDevices = async () => {
    try {
      const [nextDevices, nextMicInfo] = await Promise.all([
        api.audioDevices(),
        api.virtualMicInfo(),
      ]);
      setDevices(nextDevices);
      setMicInfo(nextMicInfo);
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const routeToVirtualMic = async () => {
    const target = devices?.virtualMic;
    if (!target) return;
    try {
      await api.setDefaultInput(target);
      setPreviousInput(devices?.defaultInput ?? null);
      setMessage(fill(t.app.defaultInputSwitched, { name: target }));
      await refreshDevices();
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const restoreInput = async () => {
    if (!previousInput) return;
    try {
      await api.setDefaultInput(previousInput);
      setMessage(fill(t.app.defaultInputRestored, { name: previousInput }));
      setPreviousInput(null);
      await refreshDevices();
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const toggleSpeak = async (enabled: boolean) => {
    try {
      await api.setSpeakEnabled(enabled);
      patchSettings({ speakEnabled: enabled });
      setMessage(enabled ? t.app.speakOn : t.app.speakOff);
      await refreshDevices();
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const openVirtualMicDownload = () => {
    api.openVirtualMicDownload().catch((reason) => setError(readError(reason)));
  };

  const importFile = async (path: string) => {
    setImporting(true);
    setMessage(t.app.importing);
    try {
      const summary = await api.importMedia(path);
      const list = await api.refreshSessions();
      setSessions(list);
      setSelectedId(summary.id);
      setSession(await api.getSession(summary.id));
      setExportPath(null);
      setView("records");
      setMessage(
        fill(t.app.imported, {
          title: summary.displayTitle,
          count: summary.lineCount,
        }),
      );
    } catch (reason) {
      const message = readError(reason);
      if (message.includes("导入已取消")) {
        setMessage(t.app.importCancelled);
      } else {
        setError(message);
      }
    } finally {
      setImporting(false);
    }
  };

  const cancelImport = () => {
    setMessage(t.app.cancellingImport);
    api.cancelImport().catch(() => {});
  };

  const pickAndImport = async () => {
    try {
      const path = await api.pickMediaFile();
      if (path) await importFile(path);
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const exportSession = async (format: string) => {
    if (!session) return;
    try {
      const result = await api.exportSession(session.id, format);
      setExportPath(result.path);
      setMessage(t.app.exported);
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const revealExport = (path: string) => {
    api.revealPath(path).catch((reason) => setError(readError(reason)));
  };

  const duplicateTemplate = async (id: string) => {
    try {
      const copy = await api.duplicateTemplate(id, "");
      setTemplates(await api.listTemplates());
      setSettings((previous) =>
        previous ? { ...previous, defaultTemplateId: copy.id } : previous,
      );
      setMessage(fill(t.app.templateCreated, { name: copy.name }));
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const removeTemplate = async (id: string) => {
    try {
      await api.deleteTemplate(id);
      setTemplates(await api.listTemplates());
      setSettings((previous) =>
        previous && previous.defaultTemplateId === id
          ? { ...previous, defaultTemplateId: "general" }
          : previous,
      );
      setMessage(t.app.templateDeleted);
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const saveTemplate = async (template: NoteTemplate) => {
    try {
      const saved = await api.saveTemplate(template);
      setTemplates(await api.listTemplates());
      setMessage(fill(t.app.templateSaved, { name: saved.name }));
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const saveGlossaryTerm = async (term: GlossaryTerm) => {
    try {
      setGlossary(await api.saveGlossaryTerm(term));
      setMessage(fill(t.app.termSaved, { term: term.term }));
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const deleteGlossaryTerm = async (term: string) => {
    try {
      setGlossary(await api.deleteGlossaryTerm(term));
      setMessage(t.app.termDeleted);
    } catch (reason) {
      setError(readError(reason));
    }
  };

  const togglePlayLine = async (line: TranscriptLine) => {
    if (!session) return;
    if (playing?.lineId === line.id) {
      // 同一句：在暂停与继续之间切换。
      try {
        const status = playing.paused
          ? await api.resumePlayback()
          : await api.pausePlayback();
        setPlaying({
          lineId: line.id,
          paused: status.paused,
          positionSeconds: status.positionSeconds,
          durationSeconds: status.durationSeconds,
        });
      } catch (reason) {
        setError(readError(reason));
      }
      return;
    }
    try {
      const status = await api.playSessionLine(session.id, line.t);
      setPlaying({
        lineId: line.id,
        paused: false,
        positionSeconds: status.positionSeconds,
        durationSeconds: status.durationSeconds,
      });
    } catch (reason) {
      setPlaying(null);
      setError(readError(reason));
    }
  };

  const stopPlayLine = async () => {
    await api.stopPlayback().catch(() => {});
    setPlaying(null);
  };

  const finishOnboarding = () => {
    if (!settings) return;
    const next = { ...settings, onboardingDone: true };
    setSettings(next);
    api.saveSettings(next).catch((reason) => setError(readError(reason)));
    // 引导里可能刚授权麦克风，进主界面顺手把设备和列表补齐。
    loadWorkspace(next).catch((reason) => setError(readError(reason)));
  };

  // 模型状态拿到之前不拦着开会，避免冷启动时误判成「没下载」。
  const activeModel = settings
    ? modelStates.find((model) => model.id === settings.asrModel)
    : undefined;
  const modelMissing = !!activeModel && !activeModel.ready;

  // 底栏只讲一件事：会议现在在听什么。试听状态不再混进来。
  const meetingLabel =
    meeting.state === "listening"
      ? settings?.meetingMode === "Room"
        ? meeting.micEnabled
          ? t.meetingLabel.roomMic
          : t.meetingLabel.micOff
        : meeting.micEnabled
          ? t.meetingLabel.onlineBoth
          : t.meetingLabel.onlineSystem
      : meeting.state === "paused"
        ? t.meetingLabel.paused
        : t.meetingLabel.idle;

  // 首次启动：先把权限和识别模型走完，未完成时不进主界面。
  if (settings && !settings.onboardingDone) {
    return (
      <SetupView
        settings={settings}
        platform={info?.platform}
        modelDownload={modelDownload}
        modelNote={modelNotes[settings.asrModel] ?? null}
        onDownloadModel={requestModelDownload}
        onCancelModelDownload={cancelModelDownload}
        onFinish={finishOnboarding}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* 标题栏设成 Overlay 后网页盖住了原生标题栏，留一条透明区域专门拖窗口。 */}
      <div className="window-drag" data-tauri-drag-region />
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-mark" src="/meetra.svg" alt="Meetra" />
          <span className="brand-text">
            <b>{t.app.brand}</b>
            {lang === "zh" && <small>Meetra</small>}
          </span>
        </div>

        <button
          className={`sidebar-cta ${meeting.state !== "idle" ? "running" : ""}`}
          disabled={meetingBusy}
          onClick={() => {
            if (meeting.state === "idle") void startMeeting();
            else setView("live");
          }}
        >
          {meeting.state === "idle" ? (
            <Mic className="sidebar-cta-icon" size={16} />
          ) : (
            <span className="sidebar-cta-dot" />
          )}
          <span className="sidebar-cta-label">
            {meeting.state === "idle"
              ? t.nav.startMeeting
              : meeting.state === "paused"
                ? t.nav.meetingPaused
                : t.nav.backToLive}
          </span>
          {meeting.state !== "idle" && (
            <b className="sidebar-cta-clock">{formatClock(meetingElapsed)}</b>
          )}
        </button>

        <nav className="nav">
          <button
            className={`nav-item ${view === "live" ? "active" : ""}`}
            onClick={() => setView("live")}
          >
            <AudioLines className="nav-icon" size={18} />
            <span>{t.nav.live}</span>
            {meeting.state !== "idle" && <small>{t.nav.listening}</small>}
          </button>
          <button
            className={`nav-item ${view === "records" ? "active" : ""}`}
            onClick={() => setView("records")}
          >
            <NotebookText className="nav-icon" size={18} />
            <span>{t.nav.records}</span>
            <span className="nav-count">{sessions.length}</span>
          </button>
          <button
            className={`nav-item ${view === "todos" ? "active" : ""}`}
            onClick={() => setView("todos")}
          >
            <ListTodo className="nav-icon" size={18} />
            <span>{t.nav.todos}</span>
          </button>
          <button
            className={`nav-item ${view === "settings" ? "active" : ""}`}
            onClick={() => setView("settings")}
          >
            <SlidersHorizontal className="nav-icon" size={18} />
            <span>{t.nav.settings}</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="status-row">
            <span
              className={`status-dot ${meeting.state !== "idle" ? "on" : ""}`}
            />
            <span>{meetingLabel}</span>
          </div>
          <div className="footer-meta">
            {info
              ? `${info.platform} · ${fill(t.nav.kernel, { version: info.version })}`
              : t.nav.readingInfo}
          </div>
          <button className="ghost small" onClick={openDataDir}>
            <FolderOpen size={13} />
            {t.nav.openDataDir}
          </button>
        </div>
      </aside>

      <main className="workspace">
        {error && (
          <div className="banner error global">
            <span>{error}</span>
            <button onClick={() => setError(null)}>{t.common.close}</button>
          </div>
        )}

        {dataDir?.issue && (
          <div className="banner warn global">
            <span>
              {dataDir.issue.kind === "missing"
                ? fill(t.banners.dataDirMissing, {
                    path: dataDir.issue.requested,
                  })
                : fill(t.banners.dataDirUnwritable, {
                    path: dataDir.issue.requested,
                    reason: dataDir.issue.reason,
                  })}
            </span>
            <button onClick={() => void restartApp()}>
              {t.banners.retryAfterFix}
            </button>
            <button onClick={() => void applyDataDir(null)}>
              {t.banners.useDefaultDir}
            </button>
            <button onClick={() => void pickDataDir()}>
              {t.banners.pickAnotherDir}
            </button>
          </div>
        )}

        {settings &&
          modelStates.length > 0 &&
          !modelStates.some(
            (model) => model.id === settings.asrModel && model.ready,
          ) &&
          view !== "settings" &&
          // 实时面板里已经有下载入口，不再重复提示。
          view !== "live" && (
            <div className="banner warn global">
              <span>
                {fill(t.banners.modelMissing, {
                  size: Math.round(
                    (modelStates.find(
                      (model) => model.id === settings.asrModel,
                    )?.totalBytes ?? 0) / 1_000_000,
                  ),
                })}
              </span>
              <button onClick={() => setView("settings")}>
                {t.banners.goDownload}
              </button>
            </div>
          )}

        {meeting.state === "idle" && meetingDetect && (
          <div className="banner ok global">
            <span>
              {fill(t.banners.appUsingMic, { name: meetingDetect.name })}
            </span>
            <button onClick={() => void startMeeting()}>
              {t.nav.startMeeting}
            </button>
            <button onClick={() => void dismissMeetingDetect()}>
              {t.banners.notNow}
            </button>
          </div>
        )}

        {loading && !settings ? (
          <div className="loading">{t.app.loading}</div>
        ) : view === "live" ? (
          <LiveView
            state={meeting.state}
            elapsed={meetingElapsed}
            micEnabled={meeting.micEnabled}
            micLevel={micLevel}
            systemAudioLevel={systemAudioLevel}
            lines={meetingLines}
            voiceNames={liveVoiceNames}
            voiceEnrolled={liveVoiceEnrolled}
            onNameVoice={(voice, name) => void nameLiveVoice(voice, name)}
            mode={settings?.meetingMode ?? "Online"}
            onModeChange={selectMeetingMode}
            notes={liveNotes}
            partials={partials}
            snapshots={snapshots}
            snapshotBusy={snapshotBusy}
            model={settings?.asrModel ?? ""}
            modelMissing={modelMissing}
            modelDownload={modelDownload}
            modelNote={modelNotes[settings?.asrModel ?? ""] ?? null}
            onDownloadModel={requestModelDownload}
            onCancelModelDownload={cancelModelDownload}
            translationOn={settings?.translationOn ?? false}
            target={settings?.target ?? "auto"}
            speakTarget={settings?.speakTarget ?? "auto"}
            speakEnabled={settings?.speakEnabled ?? false}
            systemLanguage={info?.systemLanguage ?? "zh-CN"}
            virtualMicReady={!!micInfo?.installed}
            onTranslationChange={changeTranslation}
            onTargetChange={changeTargetLanguage}
            onSpeakTargetChange={changeSpeakTarget}
            onToggleSpeak={(enabled) => void toggleSpeak(enabled)}
            busy={meetingBusy}
            error={meetingError}
            onStart={() => void startMeeting()}
            onPause={() => void togglePauseMeeting()}
            onStop={() => void stopMeeting()}
            onToggleMic={() => void toggleMeetingMic()}
            onSnapshot={() => void captureSnapshot()}
            onDismissError={() => setMeetingError(null)}
            endPending={endPending}
            endSeconds={endSeconds}
            onKeepGoing={() => void keepGoingMeeting()}
          />
        ) : view === "records" ? (
          <RecordsView
            sessions={sessions}
            groups={groups}
            templates={templates}
            selectedId={selectedId}
            session={session}
            loading={loading}
            importing={importing}
            exportPath={exportPath}
            playback={playing}
            onSelect={(id) => void selectSession(id)}
            onRefresh={() => void refresh()}
            onReloadSession={() => {
              if (selectedId) void selectSession(selectedId);
            }}
            onCreateDemo={() => void createDemo()}
            onImport={() => void pickAndImport()}
            onCancelImport={cancelImport}
            onExport={(format) => void exportSession(format)}
            onReveal={revealExport}
            onPlayLine={(line) => void togglePlayLine(line)}
            onStopPlay={() => void stopPlayLine()}
            onError={(message) => setError(message)}
            onMessage={setMessage}
          />
        ) : view === "todos" ? (
          <TodoView
            onError={(message) => setError(message)}
            onMessage={setMessage}
            onOpenSession={(id) => {
              void selectSession(id);
              setView("records");
            }}
          />
        ) : settings ? (
          <SettingsView
            settings={settings}
            presets={presets}
            templates={templates}
            providerDraft={providerDraft}
            keyInput={keyInput}
            hasKey={hasKey}
            models={models}
            modelDownload={modelDownload}
            modelNotes={modelNotes}
            onDownloadModel={requestModelDownload}
            onDownloadModels={requestModelDownloads}
            onCancelModelDownload={cancelModelDownload}
            busy={busy}
            message={message}
            error={error}
            info={info}
            micOn={micOn}
            micLevel={micLevel}
            micError={micError}
            systemAudioOn={systemAudioOn}
            systemAudioLevel={systemAudioLevel}
            systemAudioError={systemAudioError}
            onChange={patchSettings}
            onSelectProvider={selectProvider}
            onProviderChange={patchProvider}
            onPresetChange={changePreset}
            onKeyInput={setKeyInput}
            onSaveKey={() => void saveKey()}
            onDeleteKey={() => void deleteKey()}
            onCheck={() => void checkProvider()}
            onFetchModels={() => void fetchModels()}
            saveState={saveState}
            onOpenDataDir={openDataDir}
            dataDir={dataDir}
            dataBusy={dataBusy}
            dataMigration={dataMigration}
            dataNote={dataNote}
            dataError={dataError}
            onPickDataDir={() => void pickDataDir()}
            onApplyDataDir={(path) => void applyDataDir(path)}
            onCancelDataMigration={cancelDataMigration}
            onRestartApp={() => void restartApp()}
            onToggleMic={() => void toggleMic()}
            onToggleSystemAudio={() => void toggleSystemAudio()}
            onNewProvider={newProviderFromDefault}
            onDuplicateTemplate={(id) => void duplicateTemplate(id)}
            onDeleteTemplate={(id) => void removeTemplate(id)}
            onSaveTemplate={(template) => void saveTemplate(template)}
            glossary={glossary}
            onSaveGlossaryTerm={(term) => void saveGlossaryTerm(term)}
            onDeleteGlossaryTerm={(term) => void deleteGlossaryTerm(term)}
            devices={devices}
            micInfo={micInfo}
            previousInput={previousInput}
            onRefreshDevices={() => void refreshDevices()}
            onOpenVirtualMicDownload={openVirtualMicDownload}
            onRouteToVirtualMic={() => void routeToVirtualMic()}
            onRestoreInput={() => void restoreInput()}
            onToggleSpeak={(enabled) => void toggleSpeak(enabled)}
          />
        ) : null}

        {view === "live" && result && meeting.state === "idle" && (
          <div className="result-overlay" role="dialog" aria-modal="true">
            <div className="result-card">
              <div className="result-head">
                <div>
                  <h2>{result.session.title}</h2>
                  <div className="result-meta">
                    <span>{formatDuration(result.elapsed, lang)}</span>
                    <span>
                      {fill(t.result.sentences, {
                        count: result.session.lines.length,
                      })}
                    </span>
                    <span>
                      {result.session.notes
                        ? t.result.notesGenerated
                        : t.result.notesGenerating}
                    </span>
                  </div>
                </div>
                <button className="ghost small" onClick={closeResult}>
                  {t.common.close}
                </button>
              </div>

              {resultVoices.length > 0 && (
                <div className="result-block result-voices">
                  <h3>{t.result.nameSpeakers}</h3>
                  <p className="muted">{t.result.nameSpeakersHint}</p>
                  {resultVoices.map((voice) => (
                    <ResultVoiceRow
                      key={voice.voice}
                      voice={voice}
                      enrolled={resultEnrolled[voice.voice] === true}
                      onSave={(name) => void nameResultVoice(voice, name)}
                    />
                  ))}
                </div>
              )}

              {result.session.notes ? (
                <>
                  {result.session.notes.summary && (
                    <p className="result-summary">
                      {result.session.notes.summary}
                    </p>
                  )}
                  {result.session.notes.conclusions.length > 0 && (
                    <div className="result-block">
                      <h3>{t.notes.conclusions}</h3>
                      <ul>
                        {result.session.notes.conclusions
                          .slice(0, 4)
                          .map((item, index) => (
                            <li key={index}>{item.text}</li>
                          ))}
                      </ul>
                    </div>
                  )}
                  {result.session.notes.todos.length > 0 && (
                    <div className="result-block">
                      <h3>{t.notes.todos}</h3>
                      <ul>
                        {result.session.notes.todos
                          .slice(0, 4)
                          .map((item, index) => (
                            <li key={index}>
                              {item.text}
                              {item.owner && (
                                <span className="muted"> · {item.owner}</span>
                              )}
                            </li>
                          ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : (
                <p className="result-pending">{t.result.pending}</p>
              )}

              <div className="result-actions">
                <button className="ghost" onClick={openResultTranscript}>
                  {t.result.viewTranscript}
                </button>
                <button className="ghost" onClick={openResultTodos}>
                  {t.result.goTodos}
                </button>
                <button className="ghost" onClick={() => void exportResult("md")}>
                  {t.result.exportMarkdown}
                </button>
                <button className="ghost" onClick={() => void exportResult("html")}>
                  {t.result.makeSharePage}
                </button>
                <button className="primary" onClick={copyResult}>
                  {t.result.copyNotes}
                </button>
              </div>
            </div>
          </div>
        )}

        {pttOn && <div className="ptt-badge">{t.result.pttBadge}</div>}

        {message && (
          <div className="toast">
            <span>{message}</span>
            <button onClick={() => setMessage(null)}>×</button>
          </div>
        )}

        {dropActive && (
          <div className="drop-overlay">
            <div className="drop-card">
              <b>{t.result.dropTitle}</b>
              <span>{t.result.dropHint}</span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
